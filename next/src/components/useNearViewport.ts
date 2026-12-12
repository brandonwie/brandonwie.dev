'use client';

import { useEffect, useState, type RefObject } from 'react';

/** Start expensive enhancements shortly before they scroll into view, once per mount. */
export function useNearViewport(ref: RefObject<HTMLElement | null>): boolean {
	const [ready, setReady] = useState(false);

	useEffect(() => {
		const element = ref.current;
		if (!element) return;
		const observer = new IntersectionObserver(
			(entries) => {
				if (!entries.some((entry) => entry.isIntersecting)) return;
				observer.disconnect();
				setReady(true);
			},
			{ rootMargin: '900px 0px' },
		);
		observer.observe(element);
		return () => observer.disconnect();
	}, [ref]);

	return ready;
}
