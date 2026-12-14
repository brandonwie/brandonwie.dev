import type { Locale } from './posts';

const ARTICLE_ROUTE_RE = /^(\/ko)?\/posts\/[^/]+$/;

export function articlePath(slug: string, locale: Locale): string {
	return locale === 'ko' ? `/ko/posts/${slug}` : `/posts/${slug}`;
}

/** True ONLY for original article HTML routes (`/posts/[slug]` and `/ko/posts/[slug]`). */
export function isArticleRoute(pathname: string): boolean {
	const cleanPath = pathname.split(/[?#]/, 1)[0] ?? '';
	if (!ARTICLE_ROUTE_RE.test(cleanPath)) return false;
	if (cleanPath.endsWith('.md')) return false;
	return true;
}

/**
 * Leaving an article route for a non-article route uses a full document load
 * so third-party article-only scripts never persist across client transitions.
 */
export function shouldUseFullNavigation(fromPathname: string, toHref: string): boolean {
	return isArticleRoute(fromPathname) && !isArticleRoute(toHref);
}

export function sourceDate(value: string | Date | undefined): string | undefined {
	if (value === undefined) return undefined;
	return value instanceof Date ? value.toISOString() : String(value);
}
