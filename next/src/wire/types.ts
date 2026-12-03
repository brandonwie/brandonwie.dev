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

/** Why a source did not load. The page words each kind in its own language. */
export type Failure =
	| { readonly kind: 'network' | 'timeout' | 'format' }
	| { readonly kind: 'http'; readonly status: number };

/** Accounts that did not load in a run that otherwise worked. */
export interface PartialLoad {
	readonly failed: number;
	readonly total: number;
}

export interface SourceStatus {
	readonly phase: SourcePhase;
	readonly failure: Failure | null;
	readonly partial: PartialLoad | null;
	readonly retryAt: number | null;
}

export type LiveState = 'off' | 'connecting' | 'open' | 'retrying';

export interface SourceResult {
	readonly items: readonly WireItem[];
	readonly partial?: PartialLoad;
	/** Ids of stories that the source now marks as not for every reader: the page drops them. */
	readonly gone?: readonly string[];
}

/** The window the page shows. */
export const WINDOW_MS = 48 * 60 * 60 * 1000;

/** A story can be this much newer than the clock of this device says: clocks differ. */
export const CLOCK_SLACK_MS = 10 * 60 * 1000;
