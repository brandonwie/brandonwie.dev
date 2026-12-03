import { BLUESKY_ACCOUNTS } from './accounts';
import { TIMEOUT_MS, failureOf, finite, httpUrl, isRecord, text } from './parse';
import {
	fetchAuthors,
	fetchHeat,
	fetchPosts,
	postAuthor,
	postId,
	toPost,
	type Authors,
} from './sources/bluesky';
import { fetchModels, fetchPapers } from './sources/hf';
import { fetchHackerNews } from './sources/hn';
import { openStream, type Stream } from './sources/jetstream';
import {
	CLOCK_SLACK_MS,
	SOURCES,
	WINDOW_MS,
	type Failure,
	type LiveState,
	type SourceId,
	type SourceResult,
	type SourceStatus,
	type WireItem,
} from './types';

export interface WireState {
	/** Every story in the window, newest first. */
	readonly items: readonly WireItem[];
	/** Stories that arrived after the first fill; the list keeps them back until asked. */
	readonly held: ReadonlySet<string>;
	/** When a story arrived, for a story that came after the first answer of its source. */
	readonly arrivedAt: ReadonlyMap<string, number>;
	readonly status: Readonly<Record<SourceId, SourceStatus>>;
	readonly live: LiveState;
	/** Set when the stream stopped for good; Bluesky is polled from then on. */
	readonly liveFailure: Failure | null;
	/**
	 * While set, the page sends no request and takes no answer. A pause cancels
	 * the requests on their way.
	 */
	readonly paused: boolean;
	/**
	 * True once every source has answered once, the wait ran out, or the reader
	 * paused a page that shows stories.
	 */
	readonly settled: boolean;
	/** When the shown stories come from the last visit and the first fill is not complete. */
	readonly cachedAt: number | null;
}

export interface WireStore {
	subscribe(listener: () => void): () => void;
	getState(): WireState;
	start(): void;
	stop(): void;
	showHeld(): void;
	setPaused(paused: boolean): void;
}

const MINUTE = 60_000;
const EVERY: Readonly<Record<SourceId, number>> = {
	hn: 4 * MINUTE,
	papers: 30 * MINUTE,
	models: 30 * MINUTE,
	bsky: 30 * MINUTE,
};
/** Without the stream, Bluesky is polled instead. */
const BSKY_EVERY_UNSTREAMED = 5 * MINUTE;
const RECHECK_EVERY = 5 * MINUTE;
const HEAT_MAX_AGE = 12 * 60 * MINUTE;
const TICK = 20_000;
/** Longer than one request can take, so a slow first answer is still part of the first fill. */
const SETTLE_WAIT = TIMEOUT_MS + 1_000;
/** The AppView indexes a post some time after the stream delivers it. */
const INDEX_GRACE = 2 * MINUTE;
const HIDDEN_GRACE = MINUTE;
const FRESH_FOR = 10 * MINUTE;
const MAX_ITEMS = 260;
const CACHE_KEY = 'wire:v1';
const CACHE_MAX_AGE = 30 * MINUTE;
const CACHE_DELAY = 3_000;
/**
 * A key that is held down toggles the pause many times a second, so a resume
 * takes effect after this long.
 */
const RESUME_GRACE = 500;

const IDLE: SourceStatus = { phase: 'idle', failure: null, partial: null, retryAt: null };

export const EMPTY_STATE: WireState = {
	items: [],
	held: new Set(),
	arrivedAt: new Map(),
	status: { papers: IDLE, models: IDLE, hn: IDLE, bsky: IDLE },
	live: 'off',
	liveFailure: null,
	paused: false,
	settled: false,
	cachedAt: null,
};

/** The order of the list: newest first, and by id among stories of one time. */
function inOrder(a: WireItem, b: WireItem): number {
	return b.time - a.time || a.id.localeCompare(b.id);
}

function isSource(value: unknown): value is SourceId {
	return SOURCES.some((source) => source === value);
}

function fromCache(value: unknown): WireItem | null {
	if (!isRecord(value)) return null;
	const id = text(value.id);
	const title = text(value.title);
	const url = httpUrl(value.url);
	const time = finite(value.time);
	if (!id || !isSource(value.source) || !title || !url || time === null) return null;
	return {
		id,
		source: value.source,
		title,
		url,
		discussUrl: httpUrl(value.discussUrl) ?? undefined,
		time,
		heat: finite(value.heat) ?? 0,
		byline: text(value.byline) ?? undefined,
		linkKey: text(value.linkKey) ?? undefined,
		topics: Array.isArray(value.topics)
			? value.topics.filter((topic) => typeof topic === 'string')
			: [],
	};
}

/**
 * The page's data: four sources polled on their own clocks, one live stream,
 * and a copy of the last visit in session storage. Nothing runs until
 * `start`; `stop` cancels every request and timer and may be followed by
 * `start` again.
 */
export function createWireStore(): WireStore {
	let state = EMPTY_STATE;
	const listeners = new Set<() => void>();
	const byId = new Map<string, WireItem>();
	const lastRun: Record<SourceId, number> = { papers: 0, models: 0, hn: 0, bsky: 0 };
	const fails: Record<SourceId, number> = { papers: 0, models: 0, hn: 0, bsky: 0 };
	const running = new Set<SourceId | 'recheck'>();
	/** Sources whose first answer is in: a later story of theirs gets a ring. */
	const filled = new Set<SourceId>();
	/** Posts that were deleted or labelled, and when: the stream must not bring one back. */
	const retired = new Map<string, number>();
	let awaited = new Set<SourceId>(SOURCES);
	let authors: Authors | null = null;
	let stream: Stream | null = null;
	let streamFailed = false;
	let abort: AbortController | null = null;
	let ticker: ReturnType<typeof setInterval> | undefined;
	let settleTimer: ReturnType<typeof setTimeout> | undefined;
	let hiddenTimer: ReturnType<typeof setTimeout> | undefined;
	let cacheTimer: ReturnType<typeof setTimeout> | undefined;
	let resumeTimer: ReturnType<typeof setTimeout> | undefined;
	let recheckAt = 0;
	let cacheUsable = true;

	function emit(patch: Partial<WireState>): void {
		state = { ...state, ...patch };
		for (const listener of listeners) listener();
	}

	function sorted(): WireItem[] {
		return [...byId.values()].sort(inOrder);
	}

	function saveSoon(): void {
		if (!cacheUsable) return;
		clearTimeout(cacheTimer);
		cacheTimer = setTimeout(() => {
			try {
				sessionStorage.setItem(
					CACHE_KEY,
					JSON.stringify({ savedAt: Date.now(), items: state.items }),
				);
			} catch {
				// Storage can be full or blocked; the page works without the copy.
				cacheUsable = false;
			}
		}, CACHE_DELAY);
	}

	function loadCache(): void {
		let saved: unknown;
		try {
			saved = JSON.parse(sessionStorage.getItem(CACHE_KEY) ?? 'null');
		} catch {
			cacheUsable = false;
			return;
		}
		if (!isRecord(saved) || !Array.isArray(saved.items)) return;
		const savedAt = finite(saved.savedAt);
		const now = Date.now();
		if (savedAt === null || now - savedAt > CACHE_MAX_AGE) return;
		for (const value of saved.items) {
			const item = fromCache(value);
			if (!item || byId.has(item.id)) continue;
			if (item.time >= now - WINDOW_MS && item.time <= now + CLOCK_SLACK_MS)
				byId.set(item.id, item);
		}
		if (byId.size > 0) emit({ items: sorted(), cachedAt: savedAt });
	}

	function setStatus(source: SourceId, status: SourceStatus): void {
		emit({ status: { ...state.status, [source]: status } });
	}

	function merge(incoming: readonly WireItem[]): void {
		const now = Date.now();
		const held = new Set(state.held);
		const arrivedAt = new Map(state.arrivedAt);
		// A story that sorts after every story on the page joins at the end, where
		// no row moves. A story that the cap dropped comes back that way, and it is
		// not new.
		const last = state.items.findLast((item) => !state.held.has(item.id));
		// With no row on the page there is no row to keep still.
		const showing = last !== undefined;
		let marked = false;
		for (const item of incoming) {
			if (item.time < now - WINDOW_MS || item.time > now + CLOCK_SLACK_MS) continue;
			if (!byId.has(item.id) && !(last && inOrder(last, item) < 0)) {
				const later = filled.has(item.source);
				if (later) {
					arrivedAt.set(item.id, now);
					marked = true;
				}
				// A source that answers late waits too, but its stories get no ring.
				if (showing && (later || state.settled)) {
					held.add(item.id);
					marked = true;
				}
			}
			byId.set(item.id, item);
		}
		const all = sorted();
		for (const dropped of all.slice(MAX_ITEMS)) {
			byId.delete(dropped.id);
			if (held.delete(dropped.id)) marked = true;
			arrivedAt.delete(dropped.id);
		}
		const items = all.slice(0, MAX_ITEMS);
		emit(marked ? { items, held, arrivedAt } : { items });
		saveSoon();
	}

	function remove(ids: readonly string[]): void {
		const present = ids.filter((id) => byId.delete(id));
		if (present.length === 0) return;
		const held = new Set(state.held);
		const arrivedAt = new Map(state.arrivedAt);
		for (const id of present) {
			held.delete(id);
			arrivedAt.delete(id);
		}
		emit({ items: sorted(), held, arrivedAt });
		saveSoon();
	}

	/** A post that was deleted or labelled stays out, even when the stream sends it again. */
	function retire(ids: readonly string[]): void {
		const now = Date.now();
		for (const id of ids) retired.set(id, now);
		remove(ids);
	}

	function prune(now: number): void {
		remove(state.items.filter((item) => item.time < now - WINDOW_MS).map((item) => item.id));
		for (const [id, at] of retired) if (now - at > WINDOW_MS) retired.delete(id);
		const stale = [...state.arrivedAt].filter(
			([id, at]) => now - at > FRESH_FOR && !state.held.has(id),
		);
		if (stale.length === 0) return;
		const arrivedAt = new Map(state.arrivedAt);
		for (const [id] of stale) arrivedAt.delete(id);
		emit({ arrivedAt });
	}

	function settle(): void {
		clearTimeout(settleTimer);
		if (!state.settled || state.cachedAt !== null) emit({ settled: true, cachedAt: null });
	}

	function closeStream(): void {
		if (stream) {
			stream.close();
			stream = null;
			// The next poll brings the posts made while no stream is open.
			lastRun.bsky = 0;
		}
		if (state.live !== 'off') emit({ live: 'off', liveFailure: null });
	}

	function ensureStream(): void {
		if (stream || streamFailed || !abort || !authors || authors.size === 0 || state.paused) return;
		if (document.visibilityState !== 'visible') return;
		stream = openStream([...authors.keys()], {
			onCreate(did, rkey, record) {
				const id = postId(did, rkey);
				// A reconnect delivers its last events again: the copy already here has
				// the counts, and a post that was taken out stays out.
				if (!authors || byId.has(id) || retired.has(id)) return;
				const item = toPost({ did, rkey, record }, authors, Date.now());
				if (item) merge([item]);
			},
			onDelete(did, rkey) {
				retire([postId(did, rkey)]);
			},
			onState(live, failed) {
				if (live === 'off') stream = null;
				if (failed) streamFailed = true;
				emit({ live, liveFailure: failed ? { kind: 'format' } : null });
			},
		});
	}

	function hiddenPosts(shown: Authors): string[] {
		return state.items
			.filter((item) => {
				const did = postAuthor(item.id);
				return did !== null && !shown.has(did);
			})
			.map((item) => item.id);
	}

	async function load(
		source: SourceId,
		since: number,
		now: number,
		signal: AbortSignal,
	): Promise<SourceResult> {
		if (source === 'hn') return fetchHackerNews(since, signal);
		if (source === 'papers') return fetchPapers(since, now, signal);
		if (source === 'models') return fetchModels(since, signal);
		// An account can take the label against logged-out display at any time,
		// so every poll and every recheck reads the profiles again.
		const shown = await fetchAuthors(BLUESKY_ACCOUNTS, signal);
		authors = shown;
		const result = await fetchPosts(shown, since, now, signal);
		return { ...result, gone: hiddenPosts(shown) };
	}

	async function run(source: SourceId): Promise<void> {
		if (!abort || state.paused || running.has(source)) return;
		const { signal } = abort;
		running.add(source);
		if (state.status[source].phase === 'idle') setStatus(source, { ...IDLE, phase: 'loading' });
		const now = Date.now();
		lastRun[source] = now;
		try {
			const result = await load(source, now - WINDOW_MS, now, signal);
			if (signal.aborted) return;
			fails[source] = 0;
			// A source that returns a post shows that the post is public: a label can go away.
			for (const item of result.items) retired.delete(item.id);
			merge(result.items);
			if (result.gone) remove(result.gone);
			filled.add(source);
			setStatus(source, {
				phase: 'ok',
				failure: null,
				partial: result.partial ?? null,
				retryAt: null,
			});
			if (source === 'bsky') ensureStream();
		} catch (error) {
			if (signal.aborted) return;
			fails[source] += 1;
			const retryAt = Date.now() + Math.min(EVERY[source], MINUTE * 2 ** (fails[source] - 1));
			setStatus(source, { phase: 'error', failure: failureOf(error), partial: null, retryAt });
		} finally {
			// A run that `stop` cancelled must not touch the sets of the next `start`.
			if (!signal.aborted) {
				running.delete(source);
				awaited.delete(source);
				if (awaited.size === 0) settle();
			}
		}
	}

	async function recheckBluesky(): Promise<void> {
		if (!abort) return;
		const { signal } = abort;
		const now = Date.now();
		recheckAt = now;
		running.add('recheck');
		const ids = state.items
			.filter((item) => item.source === 'bsky')
			// The grace starts when a post arrives: its own time can be older.
			.filter((item) => now - (state.arrivedAt.get(item.id) ?? item.time) >= INDEX_GRACE)
			.filter((item) => now - item.time < HEAT_MAX_AGE)
			.map((item) => item.id);
		try {
			const [shown, { heat, gone }] = await Promise.all([
				fetchAuthors(BLUESKY_ACCOUNTS, signal),
				fetchHeat(ids, signal),
			]);
			if (signal.aborted) return;
			authors = shown;
			retire(gone);
			remove(hiddenPosts(shown));
			const changed: WireItem[] = [];
			for (const [id, value] of heat) {
				const item = byId.get(id);
				if (item && item.heat !== value) changed.push({ ...item, heat: value });
			}
			if (changed.length > 0) merge(changed);
		} catch {
			// The posts on screen are still valid; the next recheck asks again.
		} finally {
			if (!signal.aborted) running.delete('recheck');
		}
	}

	function due(source: SourceId, now: number): boolean {
		const { retryAt } = state.status[source];
		if (retryAt !== null) return now >= retryAt;
		const every =
			source === 'bsky' && state.live !== 'open' ? BSKY_EVERY_UNSTREAMED : EVERY[source];
		return now >= lastRun[source] + every;
	}

	function tick(): void {
		if (!abort || state.paused || document.visibilityState !== 'visible') return;
		const now = Date.now();
		prune(now);
		for (const source of SOURCES) if (due(source, now)) void run(source);
		if (now >= recheckAt + RECHECK_EVERY) void recheckBluesky();
	}

	function onVisibility(): void {
		clearTimeout(hiddenTimer);
		if (document.visibilityState === 'hidden') {
			hiddenTimer = setTimeout(closeStream, HIDDEN_GRACE);
			return;
		}
		ensureStream();
		tick();
	}

	return {
		subscribe(listener) {
			listeners.add(listener);
			return () => listeners.delete(listener);
		},
		getState: () => state,
		start() {
			if (abort) return;
			abort = new AbortController();
			awaited = new Set(SOURCES);
			filled.clear();
			recheckAt = Date.now();
			if (state.settled) emit({ settled: false });
			loadCache();
			document.addEventListener('visibilitychange', onVisibility);
			ticker = setInterval(tick, TICK);
			settleTimer = setTimeout(settle, SETTLE_WAIT);
			for (const source of SOURCES) void run(source);
		},
		stop() {
			abort?.abort();
			abort = null;
			clearInterval(ticker);
			clearTimeout(settleTimer);
			clearTimeout(hiddenTimer);
			clearTimeout(cacheTimer);
			clearTimeout(resumeTimer);
			document.removeEventListener('visibilitychange', onVisibility);
			running.clear();
			closeStream();
		},
		showHeld() {
			if (state.held.size > 0) emit({ held: new Set() });
		},
		setPaused(paused) {
			if (paused === state.paused) return;
			emit({ paused });
			clearTimeout(resumeTimer);
			if (paused) {
				closeStream();
				if (abort) {
					abort.abort();
					abort = new AbortController();
				}
				for (const job of running) {
					if (job === 'recheck') recheckAt = 0;
					else lastRun[job] = 0;
				}
				running.clear();
				if (state.items.length > 0) settle();
				else clearTimeout(settleTimer);
			} else {
				resumeTimer = setTimeout(() => {
					if (abort && !state.settled) settleTimer = setTimeout(settle, SETTLE_WAIT);
					ensureStream();
					tick();
				}, RESUME_GRACE);
			}
		},
	};
}
