'use client';

import { useEffect } from 'react';

import { isArticleRoute } from '@/content/article-contract';

function hasAdScriptLoaded(): boolean {
	return Boolean(
		window.adsbygoogle ||
		document.querySelector('script[src*="pagead2.googlesyndication.com/pagead/js/adsbygoogle.js"]'),
	);
}

/**
 * Ensures article-only ad scripts never linger after browser Back/Forward
 * transitions from an article route to a non-article route.
 *
 * Mounted strictly on eligible article pages; zero code ships to non-article routes.
 */
export function ArticleAdLifecycle() {
	useEffect(() => {
		document.documentElement.dataset.articleScriptActive = '1';

		const enforceAdFreeNonArticle = () => {
			if (!isArticleRoute(window.location.pathname) && hasAdScriptLoaded()) {
				window.location.replace(window.location.href);
			}
		};

		window.addEventListener('popstate', enforceAdFreeNonArticle);
		return () => {
			window.removeEventListener('popstate', enforceAdFreeNonArticle);
			// Catch programmatic soft navigations away from article routes.
			window.setTimeout(enforceAdFreeNonArticle, 0);
		};
	}, []);

	return null;
}
