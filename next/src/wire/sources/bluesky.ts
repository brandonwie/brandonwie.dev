import type { BlueskyAccount } from '../accounts';
import {
	finite,
	getJson,
	httpUrl,
	isRecord,
	linkKey,
	list,
	oneLine,
	text,
	WireError,
} from '../parse';
import { isAboutAi, matchTopics } from '../topics';
import type { SourceResult, WireItem } from '../types';

const APPVIEW = 'https://public.api.bsky.app/xrpc';
/** Bluesky asks logged-out surfaces to hide accounts that carry this label. */
const HIDE_LABEL = '!no-unauthenticated';
const POSTS_PER_ACCOUNT = 6;
const PARALLEL = 4;
/** `getPosts` and `getProfiles` accept 25 identifiers a request. */
const BATCH = 25;

/** Display names of the accounts that may be shown; an absent DID is hidden. */
export type Authors = ReadonlyMap<string, string>;

const POST_URI = /^at:\/\/(did:[a-z0-9:.%-]+)\/app\.bsky\.feed\.post\/([a-zA-Z0-9._~-]+)$/;
const POST_ID = /^bsky:(did:[^/]+)\/(.+)$/;

export function postId(did: string, rkey: string): string {
	return `bsky:${did}/${rkey}`;
}

export function postUri(id: string): string | null {
	const match = POST_ID.exec(id);
	return match ? `at://${match[1]}/app.bsky.feed.post/${match[2]}` : null;
}

/** The DID of the account behind a post id, or null for the id of another source. */
export function postAuthor(id: string): string | null {
	return POST_ID.exec(id)?.[1] ?? null;
}

function hasLabel(labels: unknown, value: string): boolean {
	return list(labels).some((label) => isRecord(label) && label.val === value);
}

function chunks<T>(values: readonly T[], size: number): T[][] {
	const out: T[][] = [];
	for (let index = 0; index < values.length; index += size)
		out.push(values.slice(index, index + size));
	return out;
}

/** Profiles of the curated accounts, without the ones that opted out of logged-out display. */
export async function fetchAuthors(
	accounts: readonly BlueskyAccount[],
	signal: AbortSignal,
): Promise<Authors> {
	const authors = new Map<string, string>();
	for (const batch of chunks(accounts, BATCH)) {
		const params = new URLSearchParams();
		for (const account of batch) params.append('actors', account.did);
		const body = await getJson(`${APPVIEW}/app.bsky.actor.getProfiles?${params}`, signal);
		if (!isRecord(body) || !Array.isArray(body.profiles)) throw new WireError({ kind: 'format' });
		for (const profile of body.profiles) {
			if (!isRecord(profile)) continue;
			const did = text(profile.did);
			if (!did || hasLabel(profile.labels, HIDE_LABEL)) continue;
			const name = text(profile.displayName) ?? text(profile.handle);
			if (name) authors.set(did, oneLine(name, 60));
		}
	}
	return authors;
}

export interface PostRecord {
	readonly did: string;
	readonly rkey: string;
	readonly record: unknown;
	readonly indexedAt?: unknown;
	readonly likes?: unknown;
	readonly reposts?: unknown;
}

/**
 * A post record as a wire item, or null when it is a reply, carries a label
 * of its author, is not about AI, or its author may not be shown. `createdAt`
 * is set by the author's client, so the earlier of it and the index time is
 * used.
 */
export function toPost(post: PostRecord, authors: Authors, now: number): WireItem | null {
	const name = authors.get(post.did);
	if (!name || !isRecord(post.record) || post.record.reply !== undefined) return null;
	if (isRecord(post.record.labels) && list(post.record.labels.values).length > 0) return null;
	const external =
		isRecord(post.record.embed) && isRecord(post.record.embed.external)
			? post.record.embed.external
			: null;
	const body = text(post.record.text) ?? (external ? text(external.title) : null);
	const created = Date.parse(text(post.record.createdAt) ?? '');
	const indexed = Date.parse(text(post.indexedAt) ?? '');
	const time = Math.min(
		Number.isNaN(created) ? now : created,
		Number.isNaN(indexed) ? now : indexed,
	);
	if (!body || !/^[a-zA-Z0-9._~-]+$/.test(post.rkey)) return null;
	const full = oneLine(body, 600);
	const context = external ? `${full} ${text(external.title) ?? ''}` : full;
	if (!isAboutAi(context)) return null;
	return {
		id: postId(post.did, post.rkey),
		source: 'bsky',
		title: oneLine(body, 140),
		url: `https://bsky.app/profile/${post.did}/post/${post.rkey}`,
		time,
		heat: (finite(post.likes) ?? 0) + (finite(post.reposts) ?? 0),
		byline: name,
		linkKey: external ? linkKey(httpUrl(external.uri)) : undefined,
		topics: matchTopics(context),
	};
}

function fromView(view: unknown, authors: Authors, now: number): WireItem | null {
	if (!isRecord(view) || list(view.labels).length > 0) return null;
	const uri = POST_URI.exec(text(view.uri) ?? '');
	if (!uri || !isRecord(view.author) || view.author.did !== uri[1]) return null;
	if (hasLabel(view.author.labels, HIDE_LABEL)) return null;
	return toPost(
		{
			did: uri[1],
			rkey: uri[2],
			record: view.record,
			indexedAt: view.indexedAt,
			likes: view.likeCount,
			reposts: view.repostCount,
		},
		authors,
		now,
	);
}

async function authorFeed(
	did: string,
	authors: Authors,
	since: number,
	now: number,
	signal: AbortSignal,
): Promise<WireItem[]> {
	const params = new URLSearchParams({
		actor: did,
		limit: String(POSTS_PER_ACCOUNT),
		filter: 'posts_no_replies',
	});
	const body = await getJson(`${APPVIEW}/app.bsky.feed.getAuthorFeed?${params}`, signal);
	if (!isRecord(body) || !Array.isArray(body.feed)) throw new WireError({ kind: 'format' });
	const items: WireItem[] = [];
	for (const entry of body.feed) {
		// A `reason` marks a repost of someone else's post.
		if (!isRecord(entry) || entry.reason !== undefined) continue;
		const item = fromView(entry.post, authors, now);
		if (item && item.time >= since) items.push(item);
	}
	return items;
}

/**
 * Recent posts of every shown account. One account that fails does not fail
 * the source; the count of failures comes back in `partial`.
 */
export async function fetchPosts(
	authors: Authors,
	since: number,
	now: number,
	signal: AbortSignal,
): Promise<SourceResult> {
	const dids = [...authors.keys()];
	const items: WireItem[] = [];
	let failed = 0;
	let lastError: unknown;
	let next = 0;
	async function worker(): Promise<void> {
		while (next < dids.length) {
			const did = dids[next++];
			try {
				items.push(...(await authorFeed(did, authors, since, now, signal)));
			} catch (error) {
				if (signal.aborted) throw error;
				failed += 1;
				lastError = error;
			}
		}
	}
	await Promise.all(Array.from({ length: PARALLEL }, worker));
	if (dids.length > 0 && failed === dids.length) {
		throw lastError instanceof Error ? lastError : new WireError({ kind: 'network' });
	}
	return failed > 0 ? { items, partial: { failed, total: dids.length } } : { items };
}

/**
 * Current like and repost counts for known posts. A post that no longer
 * comes back was deleted. A post that now carries a label, or whose account
 * now carries the label against logged-out display, is hidden. The ids of
 * both are returned in `gone`.
 */
export async function fetchHeat(
	ids: readonly string[],
	signal: AbortSignal,
): Promise<{ heat: Map<string, number>; gone: string[] }> {
	const heat = new Map<string, number>();
	const asked = new Map<string, string>();
	for (const id of ids) {
		const uri = postUri(id);
		if (uri) asked.set(uri, id);
	}
	for (const batch of chunks([...asked.keys()], BATCH)) {
		const params = new URLSearchParams();
		for (const uri of batch) params.append('uris', uri);
		const body = await getJson(`${APPVIEW}/app.bsky.feed.getPosts?${params}`, signal);
		if (!isRecord(body) || !Array.isArray(body.posts)) throw new WireError({ kind: 'format' });
		for (const view of body.posts) {
			if (!isRecord(view)) continue;
			const id = asked.get(text(view.uri) ?? '');
			if (!id || list(view.labels).length > 0) continue;
			if (isRecord(view.author) && hasLabel(view.author.labels, HIDE_LABEL)) continue;
			heat.set(id, (finite(view.likeCount) ?? 0) + (finite(view.repostCount) ?? 0));
		}
	}
	return { heat, gone: [...asked.values()].filter((id) => !heat.has(id)) };
}
