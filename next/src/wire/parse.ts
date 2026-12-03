import type { Failure } from './types';

export function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function text(value: unknown): string | null {
	return typeof value === 'string' && value.length > 0 ? value : null;
}

export function finite(value: unknown): number | null {
	return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

export function list(value: unknown): readonly unknown[] {
	return Array.isArray(value) ? value : [];
}

/** An absolute http(s) address, or null. The only way remote text becomes an href. */
export function httpUrl(value: unknown): string | null {
	const raw = text(value);
	if (!raw) return null;
	try {
		const url = new URL(raw);
		return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : null;
	} catch {
		return null;
	}
}

/** One line of display text: whitespace collapsed, cut at a word near `max`. */
export function oneLine(value: string, max: number): string {
	const flat = value.replace(/\s+/g, ' ').trim();
	if (flat.length <= max) return flat;
	const cut = flat.slice(0, max);
	const space = cut.lastIndexOf(' ');
	return `${cut.slice(0, space > max * 0.6 ? space : max).trimEnd()}…`;
}

const TRACKING = /^(?:utm_|ref$|ref_src$|fbclid$|gclid$|mc_cid$|mc_eid$)/;

/**
 * Identity of a linked page across sources: host, path and the query without
 * tracking parts. An arXiv paper is its id, whichever site shows it.
 */
export function linkKey(url: string | null): string | undefined {
	if (!url) return undefined;
	let parsed: URL;
	try {
		parsed = new URL(url);
	} catch {
		return undefined;
	}
	const host = parsed.hostname.replace(/^www\./, '').toLowerCase();
	if (host === 'arxiv.org' || host === 'huggingface.co') {
		const paper = /^\/(?:abs|pdf|papers)\/(\d{4}\.\d{4,5})/.exec(parsed.pathname);
		if (paper) return `arxiv:${paper[1]}`;
	}
	const path = parsed.pathname.replace(/\/+$/, '');
	const query = [...parsed.searchParams]
		.filter(([key]) => !TRACKING.test(key))
		.sort(([a], [b]) => a.localeCompare(b))
		.map(([key, value]) => `${key}=${value}`)
		.join('&');
	if (!path && !query) return undefined;
	return `${host}${path}${query ? `?${query}` : ''}`;
}

export function hostOf(url: string): string | undefined {
	try {
		return new URL(url).hostname.replace(/^www\./, '');
	} catch {
		return undefined;
	}
}

export const TIMEOUT_MS = 12_000;

/** A failed request or an unusable response, as a kind the page can word. */
export class WireError extends Error {
	readonly failure: Failure;

	constructor(failure: Failure) {
		super(failure.kind);
		this.failure = failure;
	}
}

/** The failure behind a thrown value. Nothing from a remote response reaches the page as text. */
export function failureOf(error: unknown): Failure {
	if (error instanceof WireError) return error.failure;
	return { kind: error instanceof SyntaxError ? 'format' : 'network' };
}

/**
 * GET a JSON document from a public API. No cookies and no referrer leave the
 * page. Rejects with a `WireError`, or with what `fetch` threw.
 */
export async function getJson(url: string, signal: AbortSignal): Promise<unknown> {
	const request = new AbortController();
	let timedOut = false;
	const timer = setTimeout(() => {
		timedOut = true;
		request.abort();
	}, TIMEOUT_MS);
	const forward = () => request.abort();
	signal.addEventListener('abort', forward, { once: true });
	try {
		const response = await fetch(url, {
			signal: request.signal,
			credentials: 'omit',
			referrerPolicy: 'no-referrer',
		});
		if (!response.ok) throw new WireError({ kind: 'http', status: response.status });
		return await response.json();
	} catch (error) {
		if (timedOut) throw new WireError({ kind: 'timeout' });
		throw error;
	} finally {
		clearTimeout(timer);
		signal.removeEventListener('abort', forward);
	}
}
