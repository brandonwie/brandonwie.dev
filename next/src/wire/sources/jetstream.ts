import { finite, isRecord, text } from '../parse';
import type { LiveState } from '../types';

/** Bluesky's public Jetstream v2 hosts (https://bsky.network/docs/jetstream). */
const HOSTS = ['jetstream.us-east.bsky.network', 'jetstream.us-west.bsky.network'] as const;
const METHOD = '/xrpc/network.bsky.jetstream.subscribeEvents';
const POSTS = 'app.bsky.feed.post';
const MAX_DELAY_MS = 60_000;
/** This many unreadable frames in a row means the stream format changed. */
const BAD_FRAME_LIMIT = 20;

export interface StreamHandlers {
	onCreate(did: string, rkey: string, record: unknown): void;
	onDelete(did: string, rkey: string): void;
	/** `failed`: the stream stopped for good because its frames are unreadable. */
	onState(state: LiveState, failed: boolean): void;
}

export interface Stream {
	close(): void;
}

/**
 * A live tail of new posts by the given accounts. The server filters by DID,
 * so traffic is a few events an hour. Reconnects with a growing delay and
 * resumes from the last sequence number; delivery is at-least-once.
 */
export function openStream(dids: readonly string[], handlers: StreamHandlers): Stream {
	let socket: WebSocket | null = null;
	let timer: ReturnType<typeof setTimeout> | undefined;
	let closed = false;
	let attempt = 0;
	let cursor: number | null = null;
	let badFrames = 0;

	function address(): string {
		const params = new URLSearchParams({ collections: POSTS, kinds: 'commit' });
		for (const did of dids) params.append('dids', did);
		if (cursor !== null) params.set('cursor', String(cursor));
		return `wss://${HOSTS[attempt % HOSTS.length]}${METHOD}?${params}`;
	}

	function stop(): void {
		closed = true;
		clearTimeout(timer);
		socket?.close();
		socket = null;
		handlers.onState('off', true);
	}

	function read(data: unknown): void {
		let frame: unknown;
		try {
			frame = typeof data === 'string' ? JSON.parse(data) : null;
		} catch {
			frame = null;
		}
		const event = isRecord(frame) && isRecord(frame.payload) ? frame.payload : null;
		const did = event ? text(event.did) : null;
		const rkey = event ? text(event.rkey) : null;
		if (!event || !did || !rkey) {
			badFrames += 1;
			if (badFrames >= BAD_FRAME_LIMIT) stop();
			return;
		}
		badFrames = 0;
		cursor = finite(event.seq) ?? cursor;
		if (event.collection !== POSTS) return;
		if (event.operation === 'create') handlers.onCreate(did, rkey, event.record);
		else if (event.operation === 'delete') handlers.onDelete(did, rkey);
	}

	function connect(): void {
		if (closed) return;
		handlers.onState(attempt === 0 ? 'connecting' : 'retrying', false);
		const current = new WebSocket(address(), 'xrpc.v1.json');
		socket = current;
		current.onopen = () => {
			attempt = 0;
			handlers.onState('open', false);
		};
		current.onmessage = (message) => read(message.data);
		current.onclose = () => {
			if (closed || socket !== current) return;
			socket = null;
			attempt += 1;
			handlers.onState('retrying', false);
			timer = setTimeout(connect, Math.min(MAX_DELAY_MS, 2000 * 2 ** Math.min(attempt - 1, 5)));
		};
	}

	connect();

	return {
		close() {
			if (closed) return;
			closed = true;
			clearTimeout(timer);
			socket?.close();
			socket = null;
		},
	};
}
