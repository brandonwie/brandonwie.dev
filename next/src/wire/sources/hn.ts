import {
	finite,
	getJson,
	hostOf,
	httpUrl,
	isRecord,
	linkKey,
	list,
	oneLine,
	text,
	WireError,
} from '../parse';
import { matchTopics } from '../topics';
import type { SourceResult, WireItem } from '../types';

const API = 'https://hn.algolia.com/api/v1';
const TERMS = 'AI LLM GPT OpenAI Anthropic Claude Gemini DeepSeek Llama Mistral Qwen';
const FIELDS = 'title,url,points,created_at_i,author,objectID';

/**
 * A title-only search where any one term matches. Algolia rejects a raw `>`
 * in `numericFilters`; URLSearchParams encodes it.
 */
function query(path: 'search' | 'search_by_date', since: number, minPoints: number): string {
	const params = new URLSearchParams({
		tags: 'story',
		query: TERMS,
		optionalWords: TERMS,
		restrictSearchableAttributes: 'title',
		typoTolerance: 'false',
		numericFilters: `created_at_i>${Math.floor(since / 1000)},points>=${minPoints}`,
		hitsPerPage: '60',
		attributesToRetrieve: FIELDS,
		attributesToHighlight: '[]',
	});
	return `${API}/${path}?${params}`;
}

function toItem(hit: unknown): WireItem | null {
	if (!isRecord(hit)) return null;
	const id = text(hit.objectID);
	const title = text(hit.title);
	const seconds = finite(hit.created_at_i);
	if (!id || !/^\d+$/.test(id) || !title || seconds === null) return null;
	const discussUrl = `https://news.ycombinator.com/item?id=${id}`;
	const story = httpUrl(hit.url);
	const line = oneLine(title, 200);
	return {
		id: `hn:${id}`,
		source: 'hn',
		title: line,
		url: story ?? discussUrl,
		discussUrl,
		time: seconds * 1000,
		heat: finite(hit.points) ?? 0,
		byline: story ? hostOf(story) : undefined,
		linkKey: linkKey(story),
		topics: matchTopics(line),
	};
}

function hits(body: unknown): readonly unknown[] {
	if (!isRecord(body) || !Array.isArray(body.hits)) throw new WireError({ kind: 'format' });
	return list(body.hits);
}

/** AI stories on Hacker News since `since`: the most voted and the newest. */
export async function fetchHackerNews(since: number, signal: AbortSignal): Promise<SourceResult> {
	const [top, newest] = await Promise.all([
		getJson(query('search', since, 10), signal),
		getJson(query('search_by_date', since, 3), signal),
	]);
	const byId = new Map<string, WireItem>();
	for (const hit of [...hits(top), ...hits(newest)]) {
		const item = toItem(hit);
		if (item) byId.set(item.id, item);
	}
	return { items: [...byId.values()] };
}
