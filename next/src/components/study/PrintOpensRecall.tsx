'use client';

import { useEffect } from 'react';

/** Opens each closed recall prompt while the page prints, then closes the same prompts again. */
export default function PrintOpensRecall() {
	useEffect(() => {
		let opened: HTMLDetailsElement[] = [];
		const open = () => {
			opened = [
				...document.querySelectorAll<HTMLDetailsElement>('details.study-recall:not([open])'),
			];
			for (const prompt of opened) prompt.open = true;
		};
		const restore = () => {
			for (const prompt of opened) prompt.open = false;
			opened = [];
		};
		window.addEventListener('beforeprint', open);
		window.addEventListener('afterprint', restore);
		return () => {
			window.removeEventListener('beforeprint', open);
			window.removeEventListener('afterprint', restore);
		};
	}, []);
	return null;
}
