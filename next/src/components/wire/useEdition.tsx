'use client';

import { useEffect, useRef, useState } from 'react';
import type { HistoryCopy } from '@/i18n/history-copy';

type State = 'included' | 'loading' | 'current' | 'offline' | 'failed';
type Dated = { checked: string };

/**
 * Render the checked-in edition on the server. After hydration a reader can
 * request more dates without sending their free-text search to the server.
 */
export function useEdition<T extends Dated>(
	initial: T,
	section: 'archive' | 'models',
	valid: (value: unknown) => value is T,
	fallback: (params: URLSearchParams) => T | null,
) {
	const [data, setData] = useState(initial);
	const [state, setState] = useState<State>('included');
	const last = useRef<URLSearchParams>(new URLSearchParams());
	const active = useRef<AbortController | null>(null);

	async function load(params: URLSearchParams) {
		active.current?.abort();
		const controller = new AbortController();
		active.current = controller;
		last.current = params;
		setState('loading');
		const timer = setTimeout(() => controller.abort(), 8000);
		let next: T | null;
		let status: State = 'current';
		try {
			const response = await fetch('/api/wire/' + section + '?' + params, {
				signal: controller.signal,
			});
			if (!response.ok) throw new Error('Archive unavailable');
			const body: unknown = await response.json();
			if (!valid(body)) throw new Error('Unexpected response');
			next = body;
		} catch {
			next = fallback(params);
			status = next ? 'offline' : 'failed';
		} finally {
			clearTimeout(timer);
		}
		if (active.current !== controller) return;
		setState(status);
		if (next) {
			setData(next);
			const url = new URL(window.location.href);
			url.search = params.toString();
			// The language switch loads the other locale's root document. Keep the
			// confirmed public selection without including local search text.
			const language = document.querySelector<HTMLAnchorElement>('a.language-toggle');
			if (language) language.search = url.search;
			if (url.href !== window.location.href)
				window.history.replaceState(window.history.state, '', url);
		}
	}

	useEffect(() => {
		const params = new URLSearchParams(window.location.search);
		const allowed = section === 'archive' ? ['month'] : ['board', 'from', 'to'];
		for (const name of [...params.keys()]) if (!allowed.includes(name)) params.delete(name);
		if (section === 'models' && !params.has('board')) params.set('board', 'webdev');
		void load(params);
		return () => {
			active.current?.abort();
			active.current = null;
		};
	}, []);
	return { data, state, load, retry: () => void load(last.current) };
}

export function EditionStatus({
	copy,
	state,
	checked,
	retry,
	partial = false,
}: {
	copy: HistoryCopy;
	state: State;
	checked: string;
	retry: () => void;
	partial?: boolean;
}) {
	const saved = state === 'included' || state === 'offline';
	return (
		<div className="edition-status">
			<p role="status" aria-live="polite">
				{state === 'loading' ? (
					copy.loading
				) : (
					<>
						{saved ? copy.saved : copy.loaded}{' '}
						<time dateTime={checked}>{checked.slice(0, 16).replace('T', ' ')} UTC</time>
					</>
				)}
				{partial && state === 'current' && <span>{copy.partial}</span>}
				{state === 'offline' && <span>{copy.unavailable}</span>}
				{state === 'failed' && <span>{copy.newerFailed}</span>}
			</p>
			{(state === 'offline' || state === 'failed') && (
				<button type="button" onClick={retry}>
					{copy.retry}
				</button>
			)}
		</div>
	);
}
