import { TOPICS } from './topics';
import type { SourceId, WireItem } from './types';

const FAN_STEP_MS = 12 * 60 * 1000;
const TOPIC_PILLS = 8;

/**
 * Heat as a place among the stories of the same source, 0 to 1, ties sharing
 * the middle of their span. Points, upvotes and likes are not comparable, so
 * a mark's size means "hot for its source".
 */
export function rankBySource(items: readonly WireItem[]): Map<string, number> {
	const heats = new Map<SourceId, number[]>();
	for (const item of items) {
		const values = heats.get(item.source) ?? [];
		values.push(item.heat);
		heats.set(item.source, values);
	}
	const ranks = new Map<string, number>();
	for (const item of items) {
		const values = heats.get(item.source) ?? [];
		const below = values.filter((value) => value < item.heat).length;
		const equal = values.filter((value) => value === item.heat).length;
		ranks.set(item.id, (below + equal / 2) / values.length);
	}
	return ranks;
}

/** For each story whose link another source also carries: that other source. */
export function echoes(items: readonly WireItem[]): Map<string, SourceId> {
	const byLink = new Map<string, WireItem[]>();
	for (const item of items) {
		if (!item.linkKey) continue;
		const group = byLink.get(item.linkKey) ?? [];
		group.push(item);
		byLink.set(item.linkKey, group);
	}
	const found = new Map<string, SourceId>();
	for (const group of byLink.values()) {
		for (const item of group) {
			const other = group.find((candidate) => candidate.source !== item.source);
			if (other) found.set(item.id, other.source);
		}
	}
	return found;
}

/**
 * Where a story sits in time on the spiral. Hugging Face stamps a day's
 * papers with one instant, so stories of one source that share a timestamp
 * trail behind it in steps, hottest first. A story never moves forward.
 */
export function spiralTimes(items: readonly WireItem[]): Map<string, number> {
	const batches = new Map<string, WireItem[]>();
	for (const item of items) {
		const key = `${item.source}:${item.time}`;
		const batch = batches.get(key) ?? [];
		batch.push(item);
		batches.set(key, batch);
	}
	const times = new Map<string, number>();
	for (const batch of batches.values()) {
		batch
			.sort((a, b) => b.heat - a.heat || a.id.localeCompare(b.id))
			.forEach((item, index) => times.set(item.id, item.time - index * FAN_STEP_MS));
	}
	return times;
}

export interface TopicCount {
	readonly id: string;
	readonly label: string;
	readonly count: number;
}

/**
 * The subjects most stories share now; a subject needs two stories to count.
 * `keep` stays in the result whatever its count, so the reader can always
 * turn a picked subject off again.
 */
export function topTopics(items: readonly WireItem[], keep: string | null = null): TopicCount[] {
	const counts = new Map<string, number>();
	for (const item of items) {
		for (const topic of item.topics) counts.set(topic, (counts.get(topic) ?? 0) + 1);
	}
	const ranked = TOPICS.map((topic) => ({
		id: topic.id,
		label: topic.label,
		count: counts.get(topic.id) ?? 0,
	})).sort((a, b) => b.count - a.count);
	const top = ranked.filter((topic) => topic.count >= 2).slice(0, TOPIC_PILLS);
	const kept = ranked.find((topic) => topic.id === keep);
	return kept && !top.includes(kept) ? [...top, kept] : top;
}
