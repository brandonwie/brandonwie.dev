'use client';

import { useEffect, useRef, useState } from 'react';

import type { Heading } from '@/markdown/pipeline';

/**
 * The contents of a post. The article renders it twice and CSS shows one:
 * `rail` is the sticky list beside the text on wide screens, `inline` the
 * collapsed block above the text on narrow ones. Links are plain anchors, so the
 * address carries the section and Back returns to where the reader was.
 */
export function TableOfContents({
	headings,
	title,
	variant,
}: {
	headings: readonly Heading[];
	title: string;
	variant: 'rail' | 'inline';
}) {
	const nav = useRef<HTMLElement>(null);
	const [active, setActive] = useState('');
	const [open, setOpen] = useState(false);

	useEffect(() => {
		const rail = nav.current;
		const article = rail?.closest('article');
		if (!rail || !article) return;

		// A heading can skip an intersection band entirely on a jump, or leave it
		// going backwards. Cache document positions instead; scroll reads no boxes.
		const sections = headings
			.map(({ id }) => document.getElementById(id))
			.filter((element) => element !== null);
		let positions: Array<{ id: string; top: number }> = [];
		let threshold = 0;
		let current: string | undefined;
		function update() {
			const line = window.scrollY + threshold;
			const id = positions.findLast(({ top }) => top <= line)?.id ?? '';
			if (id === current) return;
			current = id;
			setActive(id);
		}
		function measure() {
			window.removeEventListener('scroll', update);
			if (!rail?.offsetWidth) return;
			const inset = parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop);
			threshold = Math.max(inset + 1, window.innerHeight / 4);
			positions = sections.map((section) => ({
				id: section.id,
				top: section.getBoundingClientRect().top + window.scrollY,
			}));
			update();
			window.addEventListener('scroll', update, { passive: true });
		}
		const size = new ResizeObserver(measure);
		size.observe(article);
		size.observe(rail);
		window.addEventListener('resize', measure);
		return () => {
			size.disconnect();
			window.removeEventListener('resize', measure);
			window.removeEventListener('scroll', update);
		};
	}, [headings]);

	useEffect(() => {
		// Scroll the rail alone, never the article or a reader's keyboard focus.
		const rail = nav.current?.parentElement;
		const link = nav.current?.querySelector('[aria-current]');
		if (!rail || rail.matches(':focus-within')) return;
		if (!link) {
			rail.scrollTop = 0;
			return;
		}
		const box = rail.getBoundingClientRect();
		const item = link.getBoundingClientRect();
		if (item.top < box.top || item.bottom > box.bottom) {
			rail.scrollTop += item.top - box.top - (box.height - item.height) / 2;
		}
	}, [active]);

	const list = (
		<ol>
			{headings.map((heading) => (
				<li key={heading.id} data-depth={heading.depth}>
					<a
						href={`#${heading.id}`}
						aria-current={active === heading.id ? 'location' : undefined}
						onClick={() => setOpen(false)}
					>
						{heading.text}
					</a>
				</li>
			))}
		</ol>
	);

	if (variant === 'inline') {
		return (
			<details
				className="toc toc--inline"
				data-pagefind-ignore
				open={open}
				onToggle={(event) => setOpen(event.currentTarget.open)}
			>
				<summary>
					{title} <span>{headings.length}</span>
				</summary>
				{list}
			</details>
		);
	}

	return (
		<nav ref={nav} className="toc toc--rail" aria-labelledby="toc-title">
			<h2 id="toc-title" className="eyebrow">
				{title}
			</h2>
			{list}
		</nav>
	);
}
