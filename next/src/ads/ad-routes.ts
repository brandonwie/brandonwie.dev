/**
 * The routes that may carry ads, and the navigation rule that keeps the ad
 * script off every other route. Client code imports this module, so it must
 * stay free of Node imports.
 *
 * The list is an allowlist: a route that is not on it renders no ad code, so a
 * new route stays ad-free until a line is added here. Each entry is the English
 * path; the Korean twin under `/ko` follows it.
 */
const AD_ROUTES: readonly string[] = [
	'/',
	'/posts/:slug',
	'/wire',
	'/wire/archive',
	'/wire/models',
	'/study',
	'/study/dsa-i',
	'/study/dsa-ii',
	'/study/dsa-iii',
	'/study/dsa-iv',
	'/study/aws-ai-practitioner',
	'/system/b3',
	'/about',
];

const KO_PREFIX = /^\/ko(?=\/|$)/;
const SCHEME_OR_HOST = /^(?:[a-z][a-z\d+.-]*:|\/\/)/i;

function routePattern(route: string): RegExp {
	const source = route
		.split('/')
		.map((part) => (part === ':slug' ? '[^/]+' : part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')))
		.join('/');
	return new RegExp(`^${source}$`);
}

const AD_ROUTE_PATTERNS = AD_ROUTES.map(routePattern);

/**
 * The site path of an href without its query, hash, locale prefix or trailing
 * slash, or null when the href leaves the site's own paths.
 */
function routeOf(href: string): { path: string; locale: 'en' | 'ko' } | null {
	if (SCHEME_OR_HOST.test(href)) return null;
	const pathname = href.split(/[?#]/, 1)[0] ?? '';
	if (!pathname.startsWith('/')) return null;
	const trimmed = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;
	const locale = KO_PREFIX.test(trimmed) ? 'ko' : 'en';
	const path = trimmed.replace(KO_PREFIX, '') || '/';
	return { path, locale };
}

/** Whether a path may render ads. Query, hash and a trailing slash are ignored. */
export function isAdEligibleRoute(href: string): boolean {
	const route = routeOf(href);
	if (!route) return false;
	// The Markdown copy of a post (`/posts/<slug>.md`) is text for programs.
	if (route.path.endsWith('.md')) return false;
	return AD_ROUTE_PATTERNS.some((pattern) => pattern.test(route.path));
}

/**
 * Whether a click from `fromPathname` to `toHref` must load a full document, so
 * that the ad script loaded on an ad page does not run on an ad-free one.
 *
 * `linkLang` is the `lang` attribute of the link. The Korean index and article
 * pages mark a post that has no translation with `lang="en"`; its Korean URL
 * serves the English body, which renders no ads although its route is eligible.
 */
export function shouldUseFullNavigation(
	fromPathname: string,
	toHref: string,
	linkLang?: string | null,
): boolean {
	if (!isAdEligibleRoute(fromPathname)) return false;
	if (!isAdEligibleRoute(toHref)) return true;
	return Boolean(linkLang) && linkLang !== routeOf(toHref)?.locale;
}

/** The locale a path belongs to (`ko` under `/ko`, else `en`), or null off the site. */
export function routeLocale(href: string): 'en' | 'ko' | null {
	return routeOf(href)?.locale ?? null;
}

/**
 * The React key of one unit: its page, its locale and its name on the page.
 * A client navigation between two ad pages then always mounts a fresh `<ins>`,
 * because AdSense fills an `<ins>` only once.
 */
export function adSlotKey(href: string, slotkey: string): string {
	const route = routeOf(href);
	if (!route) throw new Error(`Not a site path: "${href}"`);
	const page = route.locale === 'en' ? route.path : `/ko${route.path === '/' ? '' : route.path}`;
	return `${page}#${slotkey}`;
}
