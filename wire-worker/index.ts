import edition from '../src/lib/data/wire-edition.json';
import { BOARDS, isArchive, isEdition } from '../src/lib/wire-archive';
import { ArchiveStore, json, query, ROUTES, type Database } from './store';
import { tasks, type SourceRead } from './sources';
import { readSource } from './read';

interface Bindings {
	ARCHIVE: { getByName(name: string): { fetch(request: Request): Promise<Response> } };
}
const objectName = 'wire-history-v1';

// A first-run import preserves actual dated reference editions even when an
// upstream service is temporarily down. It never refreshes their timestamps.
function seed(store: ArchiveStore) {
	const month = edition.entries[0]?.published.slice(0, 7);
	const initial = {
		entries: edition.entries,
		month,
		months: [month],
		checked: edition.checked,
		failed: [],
	};
	if (!isArchive(initial)) throw new Error('Invalid reference archive');
	store.save('reference', edition.checked, { stories: initial.entries });
	for (const board of BOARDS) {
		const editions = edition.editions.filter(isEdition).filter((row) => row.board === board);
		if (editions.length < 2) throw new Error('Invalid reference boards');
		store.save('arena-' + board, edition.checked, { editions });
	}
}

export async function collect(store: ArchiveStore, now: number, read: SourceRead = readSource) {
	const runs = store.runs();
	const initial = !runs.some((r) => r.source === 'harvest');
	if (initial) seed(store);
	const checked = new Date(now).toISOString();
	const previous = new Map(runs.map((run) => [run.source, run.attempted]));
	const failures: string[] = [];
	for (const task of tasks(now, initial)) {
		// Scheduled events may be replayed or arrive out of order.
		if ((previous.get(task.key) ?? '') >= checked) continue;
		try {
			const batch = await task.run(read);
			store.save(task.key, checked, batch);
		} catch (error) {
			store.fail(task.key, checked);
			failures.push(task.key);
			console.warn(
				'AI Wire source failed',
				task.key,
				error instanceof Error ? error.name : 'unavailable',
			);
		}
	}
	if ((previous.get('harvest') ?? '') < checked) store.save('harvest', checked, {});
	return failures;
}

// The object has no public route. Only a scheduled invocation can ask it to collect.
export class WireArchive {
	private store: ArchiveStore;
	private active: Promise<string[]> | null = null;
	constructor(state: { storage: Database }) {
		this.store = new ArchiveStore(state.storage);
	}
	async fetch(request: Request): Promise<Response> {
		const url = new URL(request.url);
		if (request.method === 'POST' && url.pathname === '/collect') {
			if (!this.active) {
				this.active = collect(this.store, Number(url.searchParams.get('time'))).finally(() => {
					this.active = null;
				});
			}
			return json({ failed: await this.active });
		}
		return query(this.store, url);
	}
}

export default {
	async fetch(request: Request, env: Bindings): Promise<Response> {
		const url = new URL(request.url);
		if (!ROUTES.includes(url.pathname)) return json({ error: 'Unknown archive route' }, 404);
		if (request.method !== 'GET') return json({ error: 'Read only' }, 405);
		// Only the three typed reads enter the object. No reader can trigger a source fetch.
		const cache =
			url.pathname === ROUTES[2]
				? undefined
				: (globalThis.caches as (CacheStorage & { default?: Cache }) | undefined)?.default;
		const key = new Request(url.toString());
		const cached = await cache?.match(key);
		if (cached) return cached;
		const response = await env.ARCHIVE.getByName(objectName).fetch(key);
		if (cache && response.ok)
			await cache.put(key, response.clone()).catch(() => {
				/* Cache is optional. */
			});
		return response;
	},
	async scheduled(event: { scheduledTime: number }, env: Bindings) {
		const request = new Request('https://wire.internal/collect?time=' + event.scheduledTime, {
			method: 'POST',
		});
		const response = await env.ARCHIVE.getByName(objectName).fetch(request);
		if (!response.ok) throw new Error('Archive collection failed');
		// Consume the response so that the call and its write barrier are finished.
		await response.text();
	},
};
