'use client';

import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';

import { useIndexAdReport } from '@/components/IndexAds';
import type { IndexCopy } from '@/i18n/copy';
import type { Locale } from '@/i18n/locale';

interface Pagefind {
	search: (
		query: string,
		options: { filters: { lang: string } },
	) => Promise<{ results: Array<{ data: () => Promise<{ url: string; excerpt: string }> }> }>;
}

/** Full-text matches read per query. Each one costs a small fetch, so only the best are read. */
const FULL_TEXT_LIMIT = 24;
const NO_HITS: ReadonlyMap<string, string> = new Map();

function sharedPrefix(a: string, b: string): number {
	let length = 0;
	while (length < a.length && length < b.length && a[length] === b[length]) length += 1;
	return length;
}

/**
 * Whether a full-text excerpt really matches the query.
 *
 * When a word is not in its index, Pagefind retries with ever shorter prefixes,
 * so a nonsense query still returns pages (a page with the letter `z` for
 * `zzzzqq`). A page is kept only when a highlighted word and a query word start
 * with the same three characters, or with the whole word when it is shorter.
 * Three is enough to keep stemmed matches such as `retry` and `retries`.
 */
function isRelevant(excerpt: string, tokens: readonly string[]): boolean {
	const marked = Array.from(excerpt.matchAll(/<mark>(.*?)<\/mark>/g), (match) =>
		match[1].toLowerCase().replace(/^[^\p{L}\p{N}]+/u, ''),
	);
	return tokens.some((token) =>
		marked.some((word) => sharedPrefix(word, token) >= Math.min(3, token.length)),
	);
}

let runtime: Promise<Pagefind> | undefined;

/**
 * Pagefind writes its runtime into the build output after the bundler has run,
 * so the import must stay invisible to the bundler.
 */
function loadPagefind(): Promise<Pagefind> {
	runtime ??= new Function('path', 'return import(path)')(
		'/pagefind/pagefind.js',
	) as Promise<Pagefind>;
	return runtime;
}

/** `/ko/posts/some-slug.html` to `some-slug`. */
function slugOf(url: string): string {
	return (
		url
			.replace(/\.html$/, '')
			.replace(/\/$/, '')
			.split('/')
			.pop() ?? ''
	);
}

const haystacks = new WeakMap<HTMLElement, string>();
const excerpts = new WeakMap<HTMLElement, string>();

/** The text the instant filter matches: title, category and tags, lower-cased. */
function textOf(row: HTMLElement): string {
	let text = haystacks.get(row);
	if (text === undefined) {
		const title = row.querySelector('[data-title]')?.textContent ?? '';
		text = `${title} ${row.dataset.category} ${row.dataset.tags}`.toLowerCase();
		haystacks.set(row, text);
	}
	return text;
}

/** Show a full-text excerpt under a row's title, or remove it. */
function setExcerpt(row: HTMLElement, html: string | undefined): void {
	if (excerpts.get(row) === html) return;
	let slot = row.querySelector<HTMLElement>('.index__hit');
	if (html === undefined) {
		excerpts.delete(row);
		slot?.remove();
		return;
	}
	if (!slot) {
		slot = document.createElement('span');
		slot.className = 'index__hit';
		row.querySelector('a')?.append(slot);
	}
	// Pagefind escapes the page text and adds only <mark>; the pages are this site's own.
	slot.innerHTML = html;
	excerpts.set(row, html);
}

function firstVisibleRow(): HTMLElement | null {
	return document.querySelector<HTMLElement>('#post-list [data-post]:not([hidden]) [data-row]');
}

/**
 * Search box, category tabs and result count for the post index.
 *
 * The rows are server-rendered siblings. This component hides the ones that do
 * not match and never renders them itself. Typing filters titles, categories
 * and tags at once; a full-text search runs just after and adds the posts whose
 * body matches, each with an excerpt. The filter is kept in the address
 * (`?q=`, `?category=`, `?tag=`), so a filtered list can be linked to.
 */
export function PostFilter({
	locale,
	total,
	categories,
	copy,
}: {
	locale: Locale;
	total: number;
	categories: ReadonlyArray<{ name: string; count: number }>;
	copy: IndexCopy['filter'];
}) {
	const [query, setQuery] = useState('');
	const [category, setCategory] = useState('');
	const [tag, setTag] = useState('');
	// Never mix one query's body matches with the next query's instant results.
	const [result, setResult] = useState<{
		text: string;
		hits: ReadonlyMap<string, string> | null;
	}>();
	const text = query.trim();
	const fullText = result?.text === text ? result.hits : undefined;
	const hits = fullText ?? NO_HITS;
	const filtered = text !== '' || category !== '' || tag !== '';
	const [shown, setShown] = useState(total);
	// False until the address has been read, so the first paint never rewrites it.
	const [restored, setRestored] = useState(false);
	const input = useRef<HTMLInputElement>(null);
	const tabs = useRef<HTMLDivElement>(null);
	const reportFilter = useIndexAdReport();

	useEffect(() => {
		function read(search: string) {
			const params = new URLSearchParams(search);
			setQuery(params.get('q') ?? '');
			setCategory(params.get('category') ?? '');
			setTag(params.get('tag') ?? '');
		}
		read(window.location.search);
		setRestored(true);
		// The header's search control links to `#search` from every other page.
		// That reader is about to filter, so the list requests no ads for them.
		if (window.location.hash === '#search') {
			input.current?.focus();
			reportFilter(true);
		}

		// A link to this same page with another filter (the brand or "Posts" from
		// a filtered list) does not mount the filter again, so the filter takes
		// the click itself: one new history entry, then the list follows the
		// address. It runs in the capture phase, before the router's own handler,
		// which would add its entry after this component rewrote the current one.
		// A link with a hash (`#search`, the skip link) only moves focus.
		function onClick(event: MouseEvent) {
			if (event.button !== 0) return;
			if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
			const link = event.target instanceof Element ? event.target.closest('a[href]') : null;
			if (!(link instanceof HTMLAnchorElement) || link.target || link.hash) return;
			if (link.origin !== window.location.origin) return;
			if (link.pathname !== window.location.pathname) return;
			if (link.search === window.location.search) return;
			event.preventDefault();
			event.stopPropagation();
			window.history.pushState(null, '', link.href);
			window.scrollTo(0, 0);
			read(link.search);
		}
		// Back and Forward between two filters of this page.
		const onPopState = () => read(window.location.search);
		document.addEventListener('click', onClick, true);
		window.addEventListener('popstate', onPopState);
		return () => {
			document.removeEventListener('click', onClick, true);
			window.removeEventListener('popstate', onPopState);
		};
	}, [reportFilter]);

	useEffect(() => {
		// A shared filter or Back can select a tab outside the phone's scroll strip.
		// Move just the strip, not the page (which may have restored a reading position).
		const strip = tabs.current;
		const selected = strip?.querySelector('[aria-pressed="true"]');
		if (!strip || !selected) return;
		const size = new ResizeObserver(() => {
			const bounds = strip.getBoundingClientRect();
			const tab = selected.getBoundingClientRect();
			if (tab.left < bounds.left || tab.right > bounds.right) {
				strip.scrollLeft += tab.left - bounds.left - (bounds.width - tab.width) / 2;
			}
		});
		size.observe(strip);
		size.observe(selected);
		return () => size.disconnect();
	}, [category]);

	useEffect(() => {
		if (text.length < 2) return;
		// A late answer to an older query must not replace a newer one.
		let stale = false;
		const timer = window.setTimeout(async () => {
			try {
				const pagefind = await loadPagefind();
				if (stale) return;
				const { results } = await pagefind.search(text, { filters: { lang: locale } });
				if (stale) return;
				const pages = await Promise.all(
					results.slice(0, FULL_TEXT_LIMIT).map((result) => result.data()),
				);
				if (stale) return;
				const tokens = text.toLowerCase().split(/\s+/);
				setResult({
					text,
					hits: new Map(
						pages
							.filter((page) => isRelevant(page.excerpt, tokens))
							.map((page) => [slugOf(page.url), page.excerpt]),
					),
				});
			} catch {
				if (stale) return;
				runtime = undefined;
				setResult({ text, hits: null });
			}
		}, 160);
		return () => {
			stale = true;
			window.clearTimeout(timer);
		};
	}, [text, locale]);

	// A layout effect, so the list units leave the DOM in the same task as the
	// filter change and no served unit stands in a year the next effect hides.
	useLayoutEffect(() => {
		if (restored) reportFilter(filtered);
	}, [restored, filtered, reportFilter]);

	useEffect(() => {
		if (!restored) return;
		const tokens = text.toLowerCase().split(/\s+/).filter(Boolean);
		let count = 0;
		for (const group of document.querySelectorAll<HTMLElement>('#post-list [data-year]')) {
			let any = false;
			for (const row of group.querySelectorAll<HTMLElement>('[data-post]')) {
				const excerpt = hits.get(row.dataset.post ?? '');
				const visible =
					(category === '' || row.dataset.category === category) &&
					(tag === '' || (row.dataset.tags ?? '').includes(`,${tag},`)) &&
					(tokens.length === 0 ||
						excerpt !== undefined ||
						tokens.every((token) => textOf(row).includes(token)));
				row.toggleAttribute('hidden', !visible);
				setExcerpt(row, visible ? excerpt : undefined);
				if (visible) {
					any = true;
					count += 1;
				}
			}
			group.toggleAttribute('hidden', !any);
		}
		setShown(count);
	}, [restored, text, category, tag, hits]);

	useEffect(() => {
		if (!restored) return;
		const params = new URLSearchParams();
		if (text) params.set('q', text);
		if (category) params.set('category', category);
		if (tag) params.set('tag', tag);
		const search = text || category || tag ? `?${params}` : '';
		// The language switch is a native link across root layouts. Keep its actual
		// address current for keyboard navigation, copying and opening in a new tab.
		const language = document.querySelector<HTMLAnchorElement>('a.language-toggle');
		if (language) language.search = search;
		if (search !== window.location.search) {
			window.history.replaceState(
				null,
				'',
				`${window.location.pathname}${search}${window.location.hash}`,
			);
		}
	}, [restored, text, category, tag]);

	function clear() {
		setQuery('');
		setCategory('');
		setTag('');
		input.current?.focus();
	}

	function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
		// Enter can be accepting a Korean syllable, not opening the first match.
		if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
		if (event.key === 'Escape') {
			if (query) setQuery('');
			else event.currentTarget.blur();
		} else if (event.key === 'ArrowDown') {
			event.preventDefault();
			firstVisibleRow()?.focus();
		} else if (event.key === 'Enter') {
			firstVisibleRow()?.click();
		}
	}

	const emptyStatus = text.length >= 2 && fullText === undefined ? copy.searching : copy.none;
	const status = !filtered
		? copy.count.replace('{count}', String(total))
		: shown === 0
			? emptyStatus
			: copy.countFiltered.replace('{shown}', String(shown)).replace('{total}', String(total));

	return (
		<div className="index__controls" role="search">
			<div className="index__summary">
				<p className="index__count" role="status">
					{status}
				</p>
				{tag ? (
					<button
						type="button"
						className="tag"
						aria-label={copy.removeTag.replace('{tag}', tag)}
						onClick={() => {
							setTag('');
							input.current?.focus();
						}}
					>
						#{tag} <span aria-hidden="true">×</span>
					</button>
				) : null}
				{filtered ? (
					<button type="button" className="text-link" onClick={clear}>
						{copy.clear}
					</button>
				) : null}
			</div>
			<label className="index__search">
				<span className="sr-only">{copy.searchLabel}</span>
				<input
					ref={input}
					id="search"
					aria-controls="post-list"
					type="search"
					value={query}
					placeholder={copy.searchHint}
					autoComplete="off"
					autoCapitalize="off"
					spellCheck={false}
					enterKeyHint="search"
					onChange={(event) => setQuery(event.target.value)}
					onKeyDown={onKeyDown}
				/>
				<kbd className="kbd hotkey" aria-hidden="true">
					/
				</kbd>
			</label>

			<div ref={tabs} className="index__tabs" role="group" aria-label={copy.categories}>
				<button type="button" aria-pressed={category === ''} onClick={() => setCategory('')}>
					{copy.all}
				</button>
				{categories.map(({ name, count }) => (
					<button
						key={name}
						type="button"
						aria-pressed={category === name}
						onClick={() => setCategory(category === name ? '' : name)}
					>
						{name} <span>{count}</span>
					</button>
				))}
			</div>

			{fullText === null ? (
				<p className="index__note" role="status">
					{copy.fullTextUnavailable}
				</p>
			) : null}
		</div>
	);
}
