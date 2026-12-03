'use client';

import {
	useCallback,
	useEffect,
	useMemo,
	useRef,
	useState,
	useSyncExternalStore,
	type ReactNode,
} from 'react';

import type { WireCopy } from '@/i18n/copy';
import type { Locale } from '@/i18n/locale';
import { useReducedMotion } from '@/motion/useReducedMotion';
import { EMPTY_STATE, createWireStore } from '@/wire/store';
import { SOURCES, WINDOW_MS, type Failure, type SourceId, type WireItem } from '@/wire/types';
import { echoes, rankBySource, spiralTimes, topTopics } from '@/wire/view';
import { WireList, counted, rowDomId, type WireGroup, type WireRow } from './WireList';
import { WireSpiral, type SpiralMark, type SpiralReplay } from './WireSpiral';

const INTRO: SpiralReplay = { durationMs: 3200, eased: true };
const MANUAL: SpiralReplay = { durationMs: 12_000, eased: false };
const TAB_ORDER: readonly SourceId[] = ['hn', 'bsky', 'papers', 'models'];
const HALO_LIMIT = 6;
const MINUTE = 60_000;
const DAY_MS = 24 * 60 * MINUTE;

function fill(template: string, values: Record<string, string | number>): string {
	return template.replace(/\{(\w+)\}/g, (slot, key: string) =>
		key in values ? String(values[key]) : slot,
	);
}

function getServerState() {
	return EMPTY_STATE;
}

function NotesButton({
	count,
	label,
	children,
}: {
	count: number;
	label: string;
	children: ReactNode;
}) {
	const [focused, setFocused] = useState(false);
	if (count === 0 && !focused) return null;
	return (
		<details
			onFocus={() => setFocused(true)}
			onBlur={(event) => setFocused(event.currentTarget.contains(event.relatedTarget))}
		>
			<summary className="button">{label}</summary>
			<div className="wire__notes-list">{children}</div>
		</details>
	);
}

/**
 * The live part of the AI wire page: it owns the store, the clock and the
 * reader's selection, and draws the spiral beside the list.
 *
 * @param copy - resolved strings; `{…}` slots are filled here
 */
export function Wire({ locale, copy }: { locale: Locale; copy: WireCopy }) {
	const [store] = useState(createWireStore);
	const state = useSyncExternalStore(store.subscribe, store.getState, getServerState);
	const reduced = useReducedMotion();
	const [now, setNow] = useState<number | null>(null);
	const [activeId, setActiveId] = useState<string | null>(null);
	const [lane, setLane] = useState<SourceId | null>(null);
	const [topic, setTopic] = useState<string | null>(null);
	const [replay, setReplay] = useState<SpiralReplay | null>(null);
	const [halos, setHalos] = useState<readonly string[]>([]);
	const [picked, setPicked] = useState<string | null>(null);
	const [intro, setIntro] = useState(true);
	const haloed = useRef(new Set<string>());

	useEffect(() => {
		store.start();
		return () => store.stop();
	}, [store]);

	// A paused page holds its clock too, so nothing on it moves.
	useEffect(() => {
		if (state.paused) return;
		let timer: ReturnType<typeof setTimeout>;
		const beat = () => {
			setNow(Date.now());
			timer = setTimeout(beat, MINUTE - (Date.now() % MINUTE));
		};
		beat();
		return () => clearTimeout(timer);
	}, [state.paused]);

	const ready = reduced || state.settled || state.cachedAt !== null;

	useEffect(() => {
		if (reduced || state.paused) setIntro(false);
		if (reduced) {
			setReplay(null);
			setHalos([]);
		}
	}, [reduced, state.paused]);

	useEffect(() => {
		const arrived = [...state.arrivedAt.keys()].filter((id) => !haloed.current.has(id));
		if (arrived.length === 0) return;
		for (const id of arrived) haloed.current.add(id);
		if (!reduced) setHalos((current) => [...current, ...arrived].slice(-HALO_LIMIT));
	}, [state.arrivedAt, reduced]);

	useEffect(() => {
		if (!picked) return;
		const row = document.getElementById(rowDomId(picked));
		row?.focus({ preventScroll: true });
		row?.scrollIntoView({ block: 'center' });
		setPicked(null);
	}, [picked]);

	const lang = locale === 'ko' ? 'ko-KR' : 'en-US';
	const clockFormat = useMemo(
		() => new Intl.DateTimeFormat(lang, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }),
		[lang],
	);
	const dayFormat = useMemo(() => new Intl.DateTimeFormat(lang, { weekday: 'long' }), [lang]);

	const view = useMemo(
		() => ({
			rank: rankBySource(state.items),
			echo: echoes(state.items),
			at: spiralTimes(state.items),
		}),
		[state.items],
	);
	const matches = useCallback(
		(item: WireItem) =>
			(lane === null || item.source === lane) && (topic === null || item.topics.includes(topic)),
		[lane, topic],
	);

	const marks = useMemo<SpiralMark[]>(() => {
		if (!ready) return [];
		return (
			state.items
				.map((item) => ({
					id: item.id,
					source: item.source,
					at: view.at.get(item.id) ?? item.time,
					rank: view.rank.get(item.id) ?? 0.5,
					echo: view.echo.has(item.id),
					fresh: state.arrivedAt.has(item.id),
					dim: !matches(item),
				}))
				// A later mark is drawn on top: filtered-out marks go under the rest,
				// and a small mark stays above a large one.
				.sort((a, b) => Number(b.dim) - Number(a.dim) || b.rank - a.rank)
		);
	}, [ready, state.items, state.arrivedAt, view, matches]);

	const playing = reduced
		? null
		: (replay ?? (intro && now !== null && marks.length > 0 ? INTRO : null));

	const thread = useMemo(() => {
		if (topic === null || playing) return null;
		return state.items
			.filter((item) => item.topics.includes(topic))
			.map((item) => ({ id: item.id, at: view.at.get(item.id) ?? item.time }))
			.sort((a, b) => a.at - b.at)
			.map((point) => point.id);
	}, [topic, playing, state.items, view]);

	const listed = useMemo(
		() => state.items.filter((item) => !state.held.has(item.id)),
		[state.items, state.held],
	);
	// The subject row counts the stories in the list, so a waiting story does not change it.
	const topics = useMemo(() => topTopics(listed, topic), [listed, topic]);

	const groups = useMemo<WireGroup[]>(() => {
		if (now === null) return [];
		const today = new Date(now).toDateString();
		const yesterday = new Date(now - DAY_MS).toDateString();
		const byDay = new Map<string, { label: string; rows: WireRow[] }>();
		for (const item of listed) {
			if (!matches(item)) continue;
			const day = new Date(item.time).toDateString();
			const group = byDay.get(day) ?? {
				label:
					day === today
						? copy.today
						: day === yesterday
							? copy.yesterday
							: dayFormat.format(item.time),
				rows: [],
			};
			const age = (now - item.time) / WINDOW_MS;
			group.rows.push({
				item,
				weight: 1 + Math.min(5, Math.floor((view.rank.get(item.id) ?? 0.5) * 6)),
				age: age < 0.125 ? 0 : age < 0.25 ? 1 : age < 0.5 ? 2 : 3,
				echo: view.echo.get(item.id) ?? null,
				clock: clockFormat.format(item.time),
			});
			byDay.set(day, group);
		}
		return [...byDay].map(([key, group]) => ({ key, ...group }));
	}, [now, listed, matches, view, copy, clockFormat, dayFormat]);

	const active = activeId ? state.items.find((item) => item.id === activeId) : undefined;
	const phases = SOURCES.map((source) => state.status[source].phase);
	const unanswered = phases.some((phase) => phase === 'idle' || phase === 'loading');
	const loading = state.items.length === 0 && unanswered && !state.paused;
	// With no answer to show, the page is empty for that reason and not for the selection.
	const down =
		state.items.length === 0 &&
		(phases.every((phase) => phase === 'error') || (state.paused && unanswered));

	const reasonOf = (failure: Failure) =>
		failure.kind === 'http'
			? fill(copy.reason.http, { status: failure.status })
			: copy.reason[failure.kind];

	const notes: string[] = [];
	if (state.cachedAt !== null) notes.push(copy.cached);
	for (const source of SOURCES) {
		const status = state.status[source];
		if (status.failure) {
			notes.push(
				fill(state.paused ? copy.errorPaused : copy.error, {
					source: copy.source[source],
					reason: reasonOf(status.failure),
					time: status.retryAt === null ? '' : clockFormat.format(status.retryAt),
				}),
			);
		} else if (status.partial) {
			notes.push(fill(copy.partial, { source: copy.source[source], ...status.partial }));
		}
	}
	if (state.liveFailure) {
		notes.push(
			fill(state.paused ? copy.streamOffPaused : copy.streamOff, {
				reason: reasonOf(state.liveFailure),
			}),
		);
	}
	const noteLines = notes.map((note) => <p key={note}>{note}</p>);

	function pick(id: string): void {
		const item = state.items.find((candidate) => candidate.id === id);
		if (!item) return;
		if (state.held.has(id)) store.showHeld();
		if (!matches(item)) {
			setLane(null);
			setTopic(null);
		}
		setPicked(id);
	}

	function showNew(): void {
		const fresh = state.items.filter((item) => state.held.has(item.id));
		const first = fresh.find(matches) ?? fresh[0];
		if (first) pick(first.id);
	}

	function endReplay(): void {
		setIntro(false);
		setReplay(null);
	}

	function lens(clock: number | null) {
		const [top, main, sub] =
			clock !== null
				? [dayFormat.format(clock), clockFormat.format(clock), '']
				: active
					? [
							copy.source[active.source],
							clockFormat.format(active.time),
							counted(copy.heat[active.source], active.heat),
						]
					: [
							copy.now,
							now === null ? '--:--' : clockFormat.format(now),
							counted(copy.stories, state.items.length),
						];
		return (
			<>
				<span className="wire-lens__top">{top}</span>
				<span className="wire-lens__main">{main}</span>
				<span className="wire-lens__sub">{sub}</span>
			</>
		);
	}

	const liveState = state.paused ? 'paused' : state.live;

	return (
		<div className="wire__live" data-empty={listed.length === 0 ? '' : undefined}>
			{/* On a one-column page with rows, the notes wait behind a button that
			    floats: a note never moves a row. It is first here for the Tab order. */}
			<div className="wire__notes wire__notes--foot" role="status">
				<NotesButton count={notes.length} label={counted(copy.notices, notes.length)}>
					{noteLines}
				</NotesButton>
			</div>
			<div className="wire__body">
				<div className="wire__instrument">
					<WireSpiral
						marks={marks}
						now={now}
						activeId={activeId}
						thread={thread}
						threadKey={topic}
						halos={halos}
						live={state.live === 'open' && !state.paused}
						replay={playing}
						label={copy.spiralLabel}
						description={fill(copy.spiralDescription, { count: state.items.length })}
						onActive={setActiveId}
						onPick={pick}
						onHaloEnd={(id) => setHalos((current) => current.filter((halo) => halo !== id))}
						onReplayEnd={endReplay}
						lens={lens}
					/>
					<div className="wire__controls">
						<button
							type="button"
							className="button"
							data-hotkey="h"
							onClick={() => store.setPaused(!state.paused)}
						>
							<span className="hotkey" aria-hidden="true">
								[H]
							</span>
							{state.paused ? copy.resume : copy.pause}
						</button>
						{reduced ? null : (
							<button
								type="button"
								className="button"
								data-hotkey="r"
								disabled={marks.length === 0}
								onClick={() => (playing ? endReplay() : setReplay(MANUAL))}
							>
								<span className="hotkey" aria-hidden="true">
									[R]
								</span>
								{playing ? copy.stop : copy.replay}
							</button>
						)}
						<p className="wire__state" data-state={liveState}>
							{copy.state[liveState]}
						</p>
					</div>
					<div className="wire__notes wire__notes--side" role="status">
						{noteLines}
					</div>
					<p className="sr-only" role="status">
						{state.held.size > 0 ? fill(copy.newAnnounce, { count: state.held.size }) : ''}
					</p>
					<p className="wire__caption" data-active={active ? '' : undefined} aria-hidden="true">
						{active ? active.title : copy.legend}
					</p>
				</div>

				<div className="wire__feed">
					<div className="wire__tabs" role="group" aria-label={copy.sourcesLabel}>
						<button type="button" aria-pressed={lane === null} onClick={() => setLane(null)}>
							{copy.all} <span>{listed.length}</span>
						</button>
						{TAB_ORDER.map((source) => (
							<button
								type="button"
								key={source}
								aria-pressed={lane === source}
								onClick={() => setLane(lane === source ? null : source)}
							>
								{copy.source[source]}{' '}
								<span>{listed.filter((item) => item.source === source).length}</span>
							</button>
						))}
					</div>

					{topics.length > 0 ? (
						<div className="wire__topics" role="group" aria-label={copy.topics}>
							<span className="eyebrow">{copy.topics}</span>
							{topics.map((entry) => (
								<button
									type="button"
									className="tag"
									key={entry.id}
									aria-pressed={topic === entry.id}
									onClick={() => setTopic(topic === entry.id ? null : entry.id)}
								>
									{entry.label} <span>{entry.count}</span>
								</button>
							))}
						</div>
					) : null}

					<div className="wire__arrivals">
						{state.held.size > 0 ? (
							<button
								type="button"
								className="button wire__new"
								data-hotkey="n"
								data-hotkey-label={copy.showNew}
								onClick={showNew}
							>
								<span className="hotkey" aria-hidden="true">
									[N]
								</span>
								{fill(copy.newCount, { count: state.held.size })}
							</button>
						) : null}
					</div>

					{loading ? (
						<p className="wire__empty">{copy.loading}</p>
					) : down ? (
						<p className="wire__empty">{state.paused ? copy.downPaused : copy.down}</p>
					) : groups.length === 0 ? (
						<p className="wire__empty">{copy.empty}</p>
					) : (
						<WireList groups={groups} activeId={activeId} copy={copy} onActive={setActiveId} />
					)}

					<p className="wire__credits">{copy.credits}</p>
				</div>
			</div>
		</div>
	);
}
