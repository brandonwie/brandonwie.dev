/** A read-only contract shared by the static AI Wire and its archive worker. */
export const BOARDS = ['text', 'webdev', 'vision', 'search'] as const;
export type Board = (typeof BOARDS)[number];

export const LABS = {
	openai: 'OpenAI',
	github: 'GitHub Copilot',
	deepmind: 'Google DeepMind',
	research: 'Google Research',
	keyword: 'Google AI',
	mistral: 'Mistral AI',
	huggingface: 'Hugging Face',
	langchain: 'LangChain',
	ollama: 'Ollama',
	naver: 'NAVER D2',
	kakao: 'Kakao Tech',
} as const;

export type Lab = keyof typeof LABS;
export type Story = {
	id: string;
	title: string;
	/** UTC publication instant. A Daily Papers pick may predate its feature. */
	published: string;
	url: string;
	source: Lab | 'arxiv';
	/** UTC day on which Hugging Face featured the preprint, if observed. */
	featured?: string;
	/** A link to a public discussion of this exact article, never a copy of a comment. */
	discussion?: string;
};

export type Ranking = {
	model: string;
	rank: number;
	rating: number;
	low: number;
	high: number;
	votes: number;
};
export type Edition = { board: Board; day: string; rows: Ranking[] };
export type Archive = {
	month: string;
	months: string[];
	entries: Story[];
	checked: string;
	failed: string[];
};
export type Comparison = {
	days: string[];
	earlier: Edition;
	later: Edition;
	checked: string;
	stale: boolean;
};

export function isBoard(value: string): value is Board {
	return BOARDS.some((board) => board === value);
}

export function validDay(day: string) {
	if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return false;
	const time = Date.parse(day);
	return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === day;
}

export function validMonth(month: string) {
	return /^\d{4}-(0[1-9]|1[0-2])$/.test(month);
}

// Match exact published names within one board. Treat a rename as an exit and an entry.
export function compareBoards(earlier: Edition, later: Edition) {
	if (earlier.board !== later.board || earlier.day >= later.day) {
		throw new Error('Choose two different dates on one board in chronological order.');
	}
	const before = new Map(earlier.rows.map((row) => [row.model, row]));
	const after = new Set(later.rows.map((row) => row.model));
	const rows = later.rows.map((row) => {
		const previous = before.get(row.model);
		return {
			...row,
			previous: previous?.rank ?? null,
			change: previous ? previous.rank - row.rank : null,
			ratingChange: previous ? row.rating - previous.rating : null,
		};
	});
	const exits = earlier.rows.filter((row) => !after.has(row.model));
	return { rows, exits, retained: rows.filter((row) => row.previous !== null).length };
}

export function sameStory(a: Story, b: Story): Story {
	// Retain the most specific evidence from each source, including the date of
	// the original submission when a later discovery comes from a curated list.
	if (a.id !== b.id) throw new Error('Mismatched story IDs.');
	const merged = { ...a, ...b };
	if (a.source === 'arxiv' && b.featured) {
		merged.published = a.published;
		merged.title = a.title;
	}
	if (a.featured && b.featured && a.featured < b.featured) merged.featured = a.featured;
	return merged;
}

export function publicationUrl(value: string): boolean {
	try {
		const url = new URL(value);
		return url.protocol === 'https:' && !url.username && !url.password && !url.port;
	} catch {
		return false;
	}
}

export function isArchive(value: unknown): value is Archive {
	const data = value as Archive | null;
	return (
		!!data &&
		validMonth(data.month) &&
		Array.isArray(data.months) &&
		data.months.every(validMonth) &&
		data.months.includes(data.month) &&
		typeof data.checked === 'string' &&
		Number.isFinite(Date.parse(data.checked)) &&
		Array.isArray(data.failed) &&
		data.failed.every((key) => typeof key === 'string') &&
		Array.isArray(data.entries) &&
		data.entries.every(
			(row) =>
				row &&
				typeof row.title === 'string' &&
				typeof row.id === 'string' &&
				typeof row.published === 'string' &&
				row.published.startsWith(data.month + '-') &&
				Number.isFinite(Date.parse(row.published)) &&
				publicationUrl(row.url) &&
				(row.source === 'arxiv' || Object.hasOwn(LABS, row.source)) &&
				(row.featured === undefined || validDay(row.featured)) &&
				(row.discussion === undefined || /^\d+$/.test(row.discussion)),
		)
	);
}

export function isEdition(value: unknown): value is Edition {
	const data = value as Edition | null;
	return (
		!!data &&
		isBoard(data.board) &&
		validDay(data.day) &&
		Array.isArray(data.rows) &&
		data.rows.length === 15 &&
		data.rows.every(
			(row, index) =>
				row &&
				typeof row.model === 'string' &&
				row.model.length > 0 &&
				Number.isInteger(row.rank) &&
				row.rank === index + 1 &&
				[row.rating, row.low, row.high].every(Number.isFinite) &&
				row.low <= row.rating &&
				row.rating <= row.high &&
				Number.isInteger(row.votes) &&
				row.votes >= 0,
		) &&
		new Set(data.rows.map((row) => row.model)).size === data.rows.length
	);
}

export function isComparison(value: unknown): value is Comparison {
	const data = value as Comparison | null;
	return (
		!!data &&
		isEdition(data.earlier) &&
		isEdition(data.later) &&
		data.earlier.board === data.later.board &&
		data.earlier.day < data.later.day &&
		Array.isArray(data.days) &&
		data.days.every(validDay) &&
		data.days.includes(data.earlier.day) &&
		data.days.includes(data.later.day) &&
		typeof data.stale === 'boolean' &&
		Number.isFinite(Date.parse(data.checked))
	);
}
