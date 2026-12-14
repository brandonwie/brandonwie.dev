import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

/** Live-verified Google AdSense manual ad unit slot IDs (ACTIVE in AdSense). */
export const ADSENSE_SLOTS = {
	display: '3945481726',
	inArticle: '3698244721',
	multiplex: '4627862218',
} as const;

export type AdSenseSlotVariant = 'display' | 'in-article' | 'multiplex';

const PUBLISHER_ID_RE = /^pub-\d{10,}$/;
const ARTICLE_ROUTE_RE = /^(\/ko)?\/posts\/[^/]+$/;

let cachedDefaultClientId: string | null = null;

/**
 * Derive and validate the `ca-pub-<digits>` client ID from `ads.txt` contents.
 *
 * Fails loudly when no valid `google.com, pub-<digits>, DIRECT` record exists
 * or when multiple conflicting Google publisher IDs are declared.
 */
export function parseAdSenseClientId(adsTxtContent: string): string {
	const publisherIds = new Set<string>();

	for (const rawLine of adsTxtContent.split(/\r?\n/)) {
		const uncommented = rawLine.split('#', 1)[0]?.trim() ?? '';
		if (!uncommented) continue;

		const fields = uncommented.split(',').map((part) => part.trim());
		if (fields.length < 3) continue;

		const [domain, accountId, relationship] = fields;
		if (domain.toLowerCase() !== 'google.com' || relationship.toUpperCase() !== 'DIRECT') {
			continue;
		}
		if (!PUBLISHER_ID_RE.test(accountId)) {
			throw new Error(`Invalid Google AdSense publisher ID in ads.txt: "${accountId}"`);
		}
		publisherIds.add(accountId);
	}

	if (publisherIds.size === 0) {
		throw new Error('No valid "google.com, pub-<digits>, DIRECT" record found in public/ads.txt');
	}
	if (publisherIds.size > 1) {
		throw new Error(
			`Conflicting Google AdSense publisher IDs found in public/ads.txt: ${[...publisherIds].join(', ')}`,
		);
	}

	const [publisherId] = publisherIds;
	return `ca-${publisherId}`;
}

/**
 * Locate and read `public/ads.txt` at build/server time and return `ca-pub-<digits>`.
 *
 * Works whether invoked from the `next/` package (`next build`) or the repo root (tests).
 */
export function readAdSenseClientId(adsTxtPath?: string): string {
	if (!adsTxtPath && cachedDefaultClientId) return cachedDefaultClientId;

	const candidates = adsTxtPath
		? [adsTxtPath]
		: [join(process.cwd(), 'public', 'ads.txt'), join(process.cwd(), '..', 'public', 'ads.txt')];

	const resolved = candidates.find((candidate) => existsSync(candidate));
	if (!resolved) {
		throw new Error(`Could not find ads.txt (checked: ${candidates.join(', ')})`);
	}

	const clientId = parseAdSenseClientId(readFileSync(resolved, 'utf8'));
	if (!adsTxtPath) cachedDefaultClientId = clientId;
	return clientId;
}

/** Canonical Google AdSense loader URL scoped to the derived `ca-pub-<digits>` client ID. */
export function adSenseScriptUrl(clientId: string): string {
	if (!/^ca-pub-\d{10,}$/.test(clientId)) {
		throw new Error(`Invalid AdSense client ID: "${clientId}"`);
	}
	return `https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${clientId}`;
}

/**
 * Strict article-only route gate.
 *
 * Returns true ONLY for original article HTML routes (`/posts/[slug]` and
 * `/ko/posts/[slug]`). Every non-article route (home, wire, archive, models,
 * about, privacy, study, system, feed, talks, `.md` exports, 404/error routes)
 * returns false.
 */
export function isAdEligibleRoute(pathname: string): boolean {
	const cleanPath = pathname.split(/[?#]/, 1)[0] ?? '';
	if (!ARTICLE_ROUTE_RE.test(cleanPath)) return false;
	if (cleanPath.endsWith('.md')) return false;
	return true;
}
