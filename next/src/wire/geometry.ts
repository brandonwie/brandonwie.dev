import { WINDOW_MS, type SourceId } from './types';

/*
  The spiral. The angle of a story is its local time of day, midnight at the
  top, clockwise. Its radius is its age: the window is 48 hours, so the path
  makes two turns, and its newest and oldest ends lie on one ray, the current
  time. Coordinates are viewBox units; the box is 2 * FIELD wide.
*/

export const FIELD = 600;
export const R_INNER = 250;
export const R_OUTER = 480;

/** Radial offset of each source lane: research inside, conversation outside. */
export const LANE: Readonly<Record<SourceId, number>> = {
	papers: -39,
	models: -13,
	hn: 13,
	bsky: 39,
};

const DAY_MS = 24 * 60 * 60 * 1000;
const HALF_LIFE_MS = 12 * 60 * 60 * 1000;
const INK_FLOOR = 0.2;
const TURN = Math.PI * 2;

/** Angle in radians of a moment's local clock time. */
export function clockAngle(time: number): number {
	const date = new Date(time);
	const minutes = date.getHours() * 60 + date.getMinutes() + date.getSeconds() / 60;
	return (minutes / 1440) * TURN - Math.PI / 2;
}

export function radiusAt(age: number): number {
	return R_OUTER - (R_OUTER - R_INNER) * (age / WINDOW_MS);
}

/** Opacity of a mark: half every 12 hours, down to a floor that keeps the second day in view. */
export function inkAt(age: number): number {
	return Math.max(INK_FLOOR, 2 ** (-age / HALF_LIFE_MS));
}

/** Radius of a mark in CSS pixels for a heat rank of 0 to 1. */
export function markSize(rank: number): number {
	return 2.5 + 6.5 * rank ** 0.75;
}

/**
 * The guide line in its own frame: age 0 on the positive x axis, older
 * points turning backward. Rotating the frame by the clock angle of "now"
 * puts it in place, so the path never changes.
 */
export const GUIDE_PATH = (() => {
	const step = 10 * 60 * 1000;
	const points: string[] = [];
	for (let age = 0; age <= WINDOW_MS; age += step) {
		const angle = (-age / DAY_MS) * TURN;
		const radius = radiusAt(age);
		points.push(
			`${(radius * Math.cos(angle)).toFixed(1)} ${(radius * Math.sin(angle)).toFixed(1)}`,
		);
	}
	return `M${points.join('L')}`;
})();

/** Hour labels: text, x and y, on a circle outside the outer turn. */
export const HOUR_MARKS: readonly (readonly [string, number, number])[] = [
	['00', 0, -572],
	['06', 572, 0],
	['12', 0, 572],
	['18', -572, 0],
];
