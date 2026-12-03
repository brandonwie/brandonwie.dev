'use client';

import {
	memo,
	useEffect,
	useLayoutEffect,
	useRef,
	useState,
	type ReactNode,
	type RefObject,
} from 'react';

import {
	FIELD,
	GUIDE_PATH,
	HOUR_MARKS,
	LANE,
	R_INNER,
	R_OUTER,
	clockAngle,
	inkAt,
	markSize,
	radiusAt,
} from '@/wire/geometry';
import { CLOCK_SLACK_MS, WINDOW_MS, type SourceId } from '@/wire/types';

export interface SpiralMark {
	readonly id: string;
	readonly source: SourceId;
	/** The mark's position in time on the spiral. */
	readonly at: number;
	/** Heat among the stories of its source, 0 to 1. */
	readonly rank: number;
	readonly echo: boolean;
	readonly fresh: boolean;
	readonly dim: boolean;
}

export interface SpiralReplay {
	readonly durationMs: number;
	readonly eased: boolean;
}

interface Placed {
	readonly el: SVGGElement;
	readonly at: number;
	readonly lane: number;
	/** Radius of the dot in CSS pixels. */
	readonly size: number;
	readonly dim: boolean;
	readonly cos: number;
	readonly sin: number;
	x: number;
	y: number;
	shown: boolean;
}

const DEFAULT_SCALE = 2.7;
const CLOCK_EVERY_MS = 100;
/** A pointer this many pixels from the centre of a dot still reaches it. */
const REACH_PX = 12;
/**
 * A live page shows a story this far ahead of `now`: the store accepts a story
 * that is `CLOCK_SLACK_MS` ahead of the device clock, and `now` moves once a
 * minute.
 */
const LIVE_LEAD_MS = CLOCK_SLACK_MS + 60_000;

function ease(progress: number): number {
	return progress < 0.5 ? 4 * progress ** 3 : 1 - (-2 * progress + 2) ** 3 / 2;
}

/**
 * One group per story. It is memoised, so the clock of a replay, which is
 * state of the spiral, does not render the marks again.
 */
const Marks = memo(function Marks({
	layer,
	marks,
	activeId,
	halos,
	scale,
	onHaloEnd,
}: {
	layer: RefObject<SVGGElement | null>;
	marks: readonly SpiralMark[];
	activeId: string | null;
	halos: readonly string[];
	scale: number;
	onHaloEnd: (id: string) => void;
}) {
	return (
		<g ref={layer}>
			{marks.map((mark) => {
				const radius = markSize(mark.rank) * scale;
				return (
					<g
						key={mark.id}
						className="wire-mark"
						data-id={mark.id}
						data-fresh={mark.fresh ? '' : undefined}
						data-dim={mark.dim ? '' : undefined}
						data-active={mark.id === activeId ? '' : undefined}
					>
						<circle className="wire-mark__ink" r={radius} />
						{mark.echo ? <circle className="wire-mark__echo" r={radius + 4 * scale} /> : null}
						{halos.includes(mark.id) ? (
							<circle
								className="wire-mark__halo"
								r={radius + 3 * scale}
								onAnimationEnd={() => onHaloEnd(mark.id)}
							/>
						) : null}
						{mark.id === activeId ? (
							<circle className="wire-mark__focus" r={radius + 7 * scale} />
						) : null}
					</g>
				);
			})}
		</g>
	);
});

/**
 * The spiral of the last 48 hours. React renders one group per story; the
 * geometry (position and fade) is written straight to those groups by
 * `paint`, on mount, each minute, and on every frame of a replay, so a
 * replay never renders the marks again.
 *
 * The pointer is matched to a story by distance, not by the element under it:
 * the dots are small and lie close together.
 *
 * @param now - null until the page has mounted; nothing is placed before then
 * @param thread - ids of the stories of the picked subject, oldest first
 * @param replay - while set, the 48 hours play back from empty to `now`
 * @param lens - the readout at the centre; receives the replay clock or null
 */
export function WireSpiral({
	marks,
	now,
	activeId,
	thread,
	threadKey,
	halos,
	live,
	replay,
	label,
	description,
	onActive,
	onPick,
	onHaloEnd,
	onReplayEnd,
	lens,
}: {
	marks: readonly SpiralMark[];
	now: number | null;
	activeId: string | null;
	thread: readonly string[] | null;
	threadKey: string | null;
	halos: readonly string[];
	live: boolean;
	replay: SpiralReplay | null;
	label: string;
	description: string;
	onActive: (id: string | null) => void;
	onPick: (id: string) => void;
	onHaloEnd: (id: string) => void;
	onReplayEnd: () => void;
	lens: (clock: number | null) => ReactNode;
}) {
	const svg = useRef<SVGSVGElement>(null);
	const frame = useRef<SVGGElement>(null);
	const layer = useRef<SVGGElement>(null);
	const line = useRef<SVGPathElement>(null);
	const placed = useRef(new Map<string, Placed>());
	const latest = useRef({ now, thread, onReplayEnd });
	const replaying = useRef(false);
	const [scale, setScale] = useState(DEFAULT_SCALE);
	const [clock, setClock] = useState<number | null>(null);

	/** @param lead - how much newer than `time` a story can be and still show */
	function paint(time: number, lead: number): void {
		for (const mark of placed.current.values()) {
			const behind = time - mark.at;
			mark.shown = behind >= -lead && behind <= WINDOW_MS;
			mark.el.style.display = mark.shown ? '' : 'none';
			if (!mark.shown) continue;
			const age = Math.max(0, behind);
			const radius = radiusAt(age) + mark.lane;
			mark.x = radius * mark.cos;
			mark.y = radius * mark.sin;
			mark.el.setAttribute('transform', `translate(${mark.x.toFixed(1)} ${mark.y.toFixed(1)})`);
			mark.el.style.setProperty('--fade', inkAt(age).toFixed(3));
		}
		frame.current?.setAttribute(
			'transform',
			`rotate(${((clockAngle(time) * 180) / Math.PI).toFixed(2)})`,
		);
		const points = (latest.current.thread ?? [])
			.map((id) => placed.current.get(id))
			.filter((mark) => mark?.shown)
			.map((mark) => `${mark?.x.toFixed(1)} ${mark?.y.toFixed(1)}`);
		line.current?.setAttribute('d', points.length > 1 ? `M${points.join('L')}` : '');
	}

	/**
	 * The story at a point of the screen: the smallest dot that holds the
	 * point, or else the nearest dot in reach.
	 */
	function markAt(clientX: number, clientY: number): string | null {
		const matrix = layer.current?.getScreenCTM();
		if (!matrix) return null;
		const point = new DOMPoint(clientX, clientY).matrixTransform(matrix.inverse());
		let found: string | null = null;
		let inside = false;
		let best = Number.POSITIVE_INFINITY;
		for (const [id, mark] of placed.current) {
			if (!mark.shown || mark.dim) continue;
			const ink = mark.size * scale;
			const distance = Math.hypot(mark.x - point.x, mark.y - point.y);
			if (distance <= ink) {
				// Of two dots of one size, the later one is drawn on top.
				if (!inside || ink <= best) {
					found = id;
					inside = true;
					best = ink;
				}
			} else if (!inside && distance <= REACH_PX * scale && distance - ink < best) {
				found = id;
				best = distance - ink;
			}
		}
		return found;
	}

	function hover(id: string | null): void {
		const cursor = id ? 'pointer' : '';
		if (svg.current && svg.current.style.cursor !== cursor) svg.current.style.cursor = cursor;
		// A pointer that leaves always clears: the render that shows the last
		// change can come after the next event.
		if (id === null || id !== activeId) onActive(id);
	}

	useLayoutEffect(() => {
		latest.current = { now, thread, onReplayEnd };
	});

	useLayoutEffect(() => {
		const groups = layer.current?.children;
		placed.current = new Map();
		marks.forEach((mark, index) => {
			const el = groups?.[index];
			if (!(el instanceof SVGGElement)) return;
			const angle = clockAngle(mark.at);
			placed.current.set(mark.id, {
				el,
				at: mark.at,
				lane: LANE[mark.source],
				size: markSize(mark.rank),
				dim: mark.dim,
				cos: Math.cos(angle),
				sin: Math.sin(angle),
				x: 0,
				y: 0,
				shown: false,
			});
		});
		if (now === null || replaying.current) return;
		// A live page also shows a story that is a little ahead of `now`. A replay
		// is exact.
		if (replay) paint(now - WINDOW_MS, 0);
		else paint(now, LIVE_LEAD_MS);
	}, [marks, now, thread, threadKey, replay]);

	useEffect(() => {
		if (!replay || latest.current.now === null) return;
		const end = latest.current.now;
		const began = performance.now();
		let request = 0;
		let lastClock = 0;
		replaying.current = true;
		const step = (at: number) => {
			const progress = Math.min(1, (at - began) / replay.durationMs);
			const time = end - WINDOW_MS * (1 - (replay.eased ? ease(progress) : progress));
			paint(time, 0);
			if (at - lastClock >= CLOCK_EVERY_MS) {
				lastClock = at;
				setClock(time);
			}
			if (progress < 1) request = requestAnimationFrame(step);
			else latest.current.onReplayEnd();
		};
		request = requestAnimationFrame(step);
		return () => {
			cancelAnimationFrame(request);
			replaying.current = false;
			setClock(null);
			if (latest.current.now !== null) paint(latest.current.now, LIVE_LEAD_MS);
		};
	}, [replay]);

	useEffect(() => {
		const element = svg.current;
		if (!element) return;
		const observer = new ResizeObserver(([entry]) => {
			if (entry.contentRect.width > 0) setScale((2 * FIELD) / entry.contentRect.width);
		});
		observer.observe(element);
		return () => observer.disconnect();
	}, []);

	useLayoutEffect(() => {
		svg.current?.style.setProperty('--k', scale.toFixed(3));
	}, [scale]);

	return (
		<div className="wire-field">
			<svg
				ref={svg}
				className="wire-field__svg"
				viewBox={`${-FIELD} ${-FIELD} ${2 * FIELD} ${2 * FIELD}`}
				role="img"
				aria-label={label}
				onPointerMove={(event) => hover(markAt(event.clientX, event.clientY))}
				onPointerLeave={() => hover(null)}
				onClick={(event) => {
					const id = markAt(event.clientX, event.clientY);
					if (id) onPick(id);
				}}
			>
				<desc>{description}</desc>
				<g className="wire-hours">
					{HOUR_MARKS.map(([hour, x, y]) => (
						<text key={hour} x={x} y={y}>
							{hour}
						</text>
					))}
				</g>
				<g ref={frame}>
					<path className="wire-guide" d={GUIDE_PATH} />
					<line className="wire-seam" x1={R_INNER - 30} x2={R_OUTER + 70} y1={0} y2={0} />
					<circle
						className="wire-now"
						data-live={live ? '' : undefined}
						cx={R_OUTER}
						cy={0}
						r={3.5 * scale}
					/>
				</g>
				{threadKey === null ? null : (
					<path ref={line} key={threadKey} className="wire-thread" pathLength={1} />
				)}
				<Marks
					layer={layer}
					marks={marks}
					activeId={activeId}
					halos={halos}
					scale={scale}
					onHaloEnd={onHaloEnd}
				/>
			</svg>
			<div className="wire-lens">{lens(clock)}</div>
		</div>
	);
}
