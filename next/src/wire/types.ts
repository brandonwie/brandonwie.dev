/** Source lanes, ordered from the centre of the spiral outward: research first, conversation last. */
export const SOURCES = ['papers', 'models', 'hn', 'bsky'] as const;

export type SourceId = (typeof SOURCES)[number];

/** One story from any source, already parsed at the boundary. */
export interface WireItem {
	readonly id: string;
	readonly source: SourceId;
	readonly title: string;
	/** Always an absolute http(s) address. */
	readonly url: string;
	readonly discussUrl?: string;
	/** Epoch milliseconds. */
	readonly time: number;
	/** The source's own attention count: points, upvotes or likes. */
	readonly heat: number;
	readonly byline?: string;
	/** Identity of the linked page across sources. */
	readonly linkKey?: string;
	readonly topics: readonly string[];
}

export type SourcePhase = 'idle' | 'loading' | 'ok' | 'error';

export interface SourceStatus {
	readonly phase: SourcePhase;
	/** A failure reason, or a partial-result warning on an `ok` phase. */
	readonly note: string | null;
	readonly retryAt: number | null;
}

export type LiveState = 'off' | 'connecting' | 'open' | 'retrying';

export interface SourceResult {
	readonly items: readonly WireItem[];
	readonly note?: string;
}

/** The window the page shows. */
export const WINDOW_MS = 48 * 60 * 60 * 1000;
