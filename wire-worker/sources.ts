import {
	BOARDS,
	isEdition,
	publicationUrl,
	validDay,
	type Board,
	type Edition,
	type Lab,
	type Ranking,
	type Story,
} from '../src/lib/wire-archive';
import { clamp, dateOf, feedBlocks, fieldOf, parseFeed, textOf, tidy } from './feed';

export const feeds: Record<Lab, string> = {
	openai: 'https://openai.com/news/rss.xml',
	github: 'https://blog.github.com/changelog/feed/',
	deepmind: 'https://deepmind.google/blog/rss.xml',
	research: 'https://research.google/blog/rss/',
	keyword: 'https://blog.google/innovation-and-ai/technology/ai/rss/',
	mistral: 'https://mistral.ai/news/rss',
	huggingface: 'https://huggingface.co/blog/feed.xml',
	langchain: 'https://www.langchain.com/blog/rss.xml',
	ollama: 'https://ollama.com/blog/rss.xml',
	naver: 'https://d2.naver.com/d2.atom',
	kakao: 'https://tech.kakao.com/feed',
};
export const ARXIV =
	'https://export.arxiv.org/api/query?search_query=cat:cs.AI+OR+cat:cs.CL+OR+cat:cs.LG+OR+cat:cs.CV&sortBy=submittedDate&sortOrder=descending&max_results=40';
export const DATASET = 'lmarena-ai/leaderboard-dataset';
const AI_TOPIC =
	/\b(?:AI|LLM|GPT|GPU|ML|RAG|MCP|agents?)\b|인공지능|머신러닝|딥러닝|생성형|언어 ?모델|에이전트|추론|파인튜닝|임베딩|프롬프트/i;
const PAPER_ID = /^\d{4}\.\d{4,5}$/;
const hr = 3_600_000;
const DAY = 24 * hr;
const asRecord = (value: unknown): Record<string, unknown> =>
	value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
const line = (value: unknown) => (typeof value === 'string' ? clamp(tidy(value), 260) : '');
const timestamp = (value: unknown) => (typeof value === 'string' ? Date.parse(value) : NaN);
export const dayAt = (time: number) => new Date(time).toISOString().slice(0, 10);

// A page may be shared through several query strings. Keep parameters that
// identify the document itself and remove only known campaign fields.
export function articleKey(raw: string): string | null {
	if (!publicationUrl(raw) || raw.length > 800) return null;
	const url = new URL(raw);
	const id = /^(?:www\.|export\.)?arxiv\.org$/.test(url.hostname)
		? url.pathname.match(/^\/(?:abs|pdf|html)\/(\d{4}\.\d{4,5})(?:v\d+)?(?:\.pdf)?\/?$/)?.[1]
		: url.hostname === 'huggingface.co'
			? url.pathname.match(/^\/papers\/(\d{4}\.\d{4,5})\/?$/)?.[1]
			: null;
	if (id) return 'paper:' + id;
	url.hash = '';
	for (const key of [...url.searchParams.keys()])
		if (/^utm_|^(?:fbclid|gclid)$/i.test(key)) url.searchParams.delete(key);
	return url.href.replace(/\/$/, '');
}

export function parseLab(xml: string, source: Lab, now: number): Story[] {
	const host = new URL(feeds[source]).hostname.replace(/^www\./, '');
	const all = parseFeed(xml, 220);
	if (!all.length) throw new Error('Unreadable feed');
	const unique = new Map<string, Story>();
	for (const item of all) {
		const id = articleKey(item.url);
		if (!id || id.startsWith('paper:') || unique.has(id)) continue;
		const url = new URL(item.url);
		if (url.hostname !== host && !url.hostname.endsWith('.' + host)) continue;
		if (source === 'github' && !/\bcopilot\b/i.test(item.title)) continue;
		if (source === 'huggingface' && !/^\/blog\/[^/]+\/?$/.test(url.pathname)) continue;
		if ((source === 'naver' || source === 'kakao') && !AI_TOPIC.test(item.title)) continue;
		if (timestamp(item.at) > now || timestamp(item.at) < now - 365 * DAY) continue;
		unique.set(id, { id, title: item.title, published: item.at, url: item.url, source });
	}
	return [...unique.values()].sort((a, b) => b.published.localeCompare(a.published)).slice(0, 24);
}

function paper(id: string, title: string, published: number): Story {
	return {
		id: 'paper:' + id,
		title,
		published: new Date(published).toISOString(),
		source: 'arxiv',
		url: 'https://arxiv.org/abs/' + id,
	};
}

export function parseArxiv(xml: string, now: number): Story[] {
	const result: Story[] = [];
	for (const block of feedBlocks(xml)) {
		const id = fieldOf(block, 'id')?.match(/arxiv\.org\/abs\/(\d{4}\.\d{4,5})(?:v\d+)?\s*$/)?.[1];
		const title = line(textOf(block, 'title'));
		const published = timestamp(dateOf(block));
		if (id && title && Number.isFinite(published) && published <= now)
			result.push(paper(id, title, published));
	}
	if (!result.length) throw new Error('No dated preprints');
	return result.slice(0, 40);
}

export function parseDaily(body: unknown, now: number): Story[] {
	if (!Array.isArray(body)) throw new Error('Unexpected Daily Papers response');
	const entries: Story[] = [];
	for (const value of body) {
		const item = asRecord(value);
		const data = asRecord(item.paper);
		const id = line(data.id);
		const title = line(item.title ?? data.title);
		const published = timestamp(data.publishedAt ?? item.publishedAt);
		const feature = timestamp(data.submittedOnDailyAt);
		if (
			!PAPER_ID.test(id) ||
			!title ||
			!Number.isFinite(published) ||
			published > now ||
			!Number.isFinite(feature) ||
			feature > now
		)
			continue;
		entries.push({ ...paper(id, title, published), featured: dayAt(feature) });
	}
	if (body.length && !entries.length) throw new Error('Unreadable Daily Papers response');
	return entries.slice(0, 14);
}

export function parseEditions(body: unknown, board: Board, now: number): Edition[] {
	const rows = asRecord(body).rows;
	if (!Array.isArray(rows)) throw new Error('Unexpected ranking response');
	const grouped = new Map<string, Ranking[]>();
	for (const entry of rows) {
		const row = asRecord(asRecord(entry).row);
		const day = line(row.leaderboard_publish_date);
		if (row.category !== 'overall' || !validDay(day) || day > dayAt(now)) continue;
		const { rank, rating, rating_lower: low, rating_upper: high, vote_count: votes } = row;
		if (
			typeof rank !== 'number' ||
			rank > 15 ||
			typeof rating !== 'number' ||
			typeof low !== 'number' ||
			typeof high !== 'number' ||
			typeof votes !== 'number'
		)
			continue;
		const bucket = grouped.get(day) ?? [];
		bucket.push({ model: line(row.model_name), rank, rating, low, high, votes });
		grouped.set(day, bucket);
	}
	const editions: Edition[] = [];
	for (const [day, rows] of grouped) {
		const edition = { board, day, rows: rows.sort((a, b) => a.rank - b.rank) };
		// The last page of a response may contain only part of an edition.
		if (isEdition(edition)) editions.push(edition);
	}
	if (!editions.length) throw new Error('No complete ranking');
	return editions.sort((a, b) => b.day.localeCompare(a.day));
}

export function boardUrl(board: Board) {
	const params = new URLSearchParams({
		dataset: DATASET,
		config: board === 'webdev' ? board : board + '_style_control',
		split: 'latest',
	});
	return 'https://datasets-server.huggingface.co/first-rows?' + params;
}

export const dailyUrl = (day: string) =>
	'https://huggingface.co/api/daily_papers?date=' + day + '&limit=14';

// Match conversations only to items already present in the archive.
export function parseDiscussions(body: unknown) {
	const hits = asRecord(body).hits;
	if (!Array.isArray(hits)) throw new Error('Unexpected discussion response');
	const links: { id: string; discussion: string }[] = [];
	for (const item of hits) {
		const { objectID, url } = asRecord(item);
		if (typeof objectID !== 'string' || !/^\d+$/.test(objectID) || typeof url !== 'string')
			continue;
		const id = articleKey(url);
		if (id) links.push({ id, discussion: objectID });
	}
	return links;
}

export function discussionsUrl(now: number) {
	const terms = 'AI LLM GPT OpenAI Anthropic Claude Gemini DeepSeek Llama Mistral Qwen arxiv';
	const params = new URLSearchParams({
		tags: 'story',
		query: terms,
		optionalWords: terms,
		restrictSearchableAttributes: 'title,url',
		numericFilters: 'created_at_i>' + Math.floor((now - 7 * DAY) / 1000) + ',points>=3',
		hitsPerPage: '100',
		attributesToRetrieve: 'url,objectID',
		attributesToHighlight: '[]',
	});
	return 'https://hn.algolia.com/api/v1/search?' + params;
}

export type Batch = {
	stories?: Story[];
	editions?: Edition[];
	links?: ReturnType<typeof parseDiscussions>;
};
export type SourceRead = (url: string) => Promise<string>;
export type Task = { key: string; run: (read: SourceRead) => Promise<Batch> };

export function tasks(now: number, initial: boolean): Task[] {
	const hour = Math.floor(now / hr);
	const labs = Object.keys(feeds) as Lab[];
	const result: Task[] = [];
	// A steady-state run visits two feeds and rotates through all
	// four boards. Cold start is bounded and includes all primary feeds.
	for (const source of initial
		? labs
		: [labs[(hour * 2) % labs.length], labs[(hour * 2 + 1) % labs.length]]) {
		result.push({
			key: source,
			run: async (read) => ({ stories: parseLab(await read(feeds[source]), source, now) }),
		});
	}
	if (initial || hour % 6 === 0)
		result.push({
			key: 'arxiv',
			run: async (read) => ({ stories: parseArxiv(await read(ARXIV), now) }),
		});
	for (const day of initial ? [0, 1, 2, 3, 4, 5, 6] : [0, 1, 2 + (hour % 5)]) {
		result.push({
			key: 'daily-' + day,
			run: async (read) => ({
				stories: parseDaily(JSON.parse(await read(dailyUrl(dayAt(now - day * DAY)))), now),
			}),
		});
	}
	for (const board of initial ? BOARDS : [BOARDS[hour % BOARDS.length]]) {
		result.push({
			key: 'arena-' + board,
			run: async (read) => ({
				editions: parseEditions(JSON.parse(await read(boardUrl(board))), board, now),
			}),
		});
	}
	result.push({
		key: 'hn',
		run: async (read) => ({ links: parseDiscussions(JSON.parse(await read(discussionsUrl(now)))) }),
	});
	return result;
}
