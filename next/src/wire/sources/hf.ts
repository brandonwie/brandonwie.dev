import { finite, getJson, isRecord, list, oneLine, text, WireError } from '../parse';
import { matchTopics } from '../topics';
import type { SourceResult, WireItem } from '../types';

const API = 'https://huggingface.co/api';
const DAY_MS = 24 * 60 * 60 * 1000;
/** A paper entry is about 6 KB, so each day's list is kept short. */
const PAPERS_PER_DAY = 14;
/** Hugging Face puts this tag on a repository that is not for all audiences. */
const ADULT_TAG = 'not-for-all-audiences';

function utcDay(time: number): string {
	return new Date(time).toISOString().slice(0, 10);
}

function toPaper(entry: unknown): WireItem | null {
	if (!isRecord(entry) || !isRecord(entry.paper)) return null;
	const id = text(entry.paper.id);
	const title = text(entry.title) ?? text(entry.paper.title);
	const time = Date.parse(text(entry.paper.submittedOnDailyAt) ?? text(entry.publishedAt) ?? '');
	if (!id || !/^\d{4}\.\d{4,5}$/.test(id) || !title || Number.isNaN(time)) return null;
	const line = oneLine(title, 200);
	return {
		id: `papers:${id}`,
		source: 'papers',
		title: line,
		url: `https://huggingface.co/papers/${id}`,
		time,
		heat: finite(entry.paper.upvotes) ?? 0,
		linkKey: `arxiv:${id}`,
		topics: matchTopics(line),
	};
}

/**
 * The papers Hugging Face featured on the current and the previous UTC day. A
 * dated request returns that day's papers, most upvoted first. Hugging Face
 * dates each paper at the start of its day, so no paper of an earlier day is
 * inside the window.
 */
export async function fetchPapers(
	since: number,
	now: number,
	signal: AbortSignal,
): Promise<SourceResult> {
	const days = [utcDay(now), utcDay(now - DAY_MS)];
	const bodies = await Promise.all(
		days.map((day) => getJson(`${API}/daily_papers?date=${day}&limit=${PAPERS_PER_DAY}`, signal)),
	);
	const items: WireItem[] = [];
	for (const body of bodies) {
		if (!Array.isArray(body)) throw new WireError({ kind: 'format' });
		for (const entry of body) {
			const item = toPaper(entry);
			if (item && item.time >= since) items.push(item);
		}
	}
	return { items };
}

/** The name of a model entry, `owner/model`, or null when the entry has no usable one. */
function modelName(entry: unknown): string | null {
	const id = isRecord(entry) ? text(entry.id) : null;
	return id && /^[\w.-]+\/[\w.-]+$/.test(id) ? id : null;
}

function toModel(entry: unknown): WireItem | null {
	const id = modelName(entry);
	if (!id || !isRecord(entry)) return null;
	const time = Date.parse(text(entry.createdAt) ?? '');
	if (Number.isNaN(time)) return null;
	return {
		id: `models:${id}`,
		source: 'models',
		title: id,
		url: `https://huggingface.co/${id}`,
		time,
		heat: finite(entry.likes) ?? 0,
		byline: text(entry.pipeline_tag) ?? undefined,
		topics: matchTopics(id.replace(/[/_-]+/g, ' ')),
	};
}

/**
 * Trending models that were created inside the window. A model that is marked
 * not for all audiences is left out and named in `gone`: a model can get the
 * mark after the page has shown it.
 */
export async function fetchModels(since: number, signal: AbortSignal): Promise<SourceResult> {
	const body = await getJson(`${API}/models?sort=trendingScore&limit=60`, signal);
	if (!Array.isArray(body)) throw new WireError({ kind: 'format' });
	const items: WireItem[] = [];
	const gone: string[] = [];
	for (const entry of body) {
		if (isRecord(entry) && list(entry.tags).includes(ADULT_TAG)) {
			const id = modelName(entry);
			if (id) gone.push(`models:${id}`);
			continue;
		}
		const item = toModel(entry);
		if (item && item.time >= since) items.push(item);
	}
	return { items, gone };
}
