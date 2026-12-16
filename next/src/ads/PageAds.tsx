import { AdPageLifecycle } from '../components/AdPageLifecycle';
import { AdSenseUnit } from '../components/AdSenseUnit';
import { articleCopy } from '../i18n/copy';
import type { Locale } from '../i18n/locale';
import { adSlotKey, isAdEligibleRoute, routeLocale } from './ad-routes';
import {
	ADSENSE_SLOTS,
	adSenseScriptUrl,
	readAdSenseClientId,
	type AdSenseSlotVariant,
} from './adsense-config';

/*
  Server components only: `adsense-config.ts` reads `public/ads.txt` from disk.
  A client component takes a unit as a `ReactNode` prop from its server page.
*/

const SLOT_ID: Record<AdSenseSlotVariant, string> = {
	display: ADSENSE_SLOTS.display,
	'in-article': ADSENSE_SLOTS.inArticle,
	multiplex: ADSENSE_SLOTS.multiplex,
};

const SLOT_KEY_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export interface PageAdSettings {
	/** `ca-pub-<digits>` from `public/ads.txt`. */
	client: string;
	/** The localized ad label: "Advertisements" in English. */
	label: string;
	/** Key prefix for units placed inside rendered Markdown (`body-display`, ...). */
	keyPrefix: string;
}

/**
 * What the ads of one page need, or null when its route shows no ads.
 *
 * @param path - the page's own path, with its locale prefix: `/wire`, `/ko/wire`
 */
export function pageAdSettings(locale: Locale, path: string): PageAdSettings | null {
	if (routeLocale(path) !== locale) {
		throw new Error(`Ad path "${path}" is not a page of the ${locale} locale`);
	}
	if (!isAdEligibleRoute(path)) return null;
	return {
		client: readAdSenseClientId(),
		label: articleCopy(locale).advertisement,
		keyPrefix: adSlotKey(path, 'body'),
	};
}

/**
 * The ad script and its lifecycle for one page. Render it once on every page
 * that renders a `PageAdUnit`; it renders nothing on a route without ads.
 */
export function PageAds({ locale, path }: { locale: Locale; path: string }) {
	const ads = pageAdSettings(locale, path);
	if (!ads) return null;
	return (
		<>
			<script async src={adSenseScriptUrl(ads.client)} crossOrigin="anonymous" />
			<AdPageLifecycle />
		</>
	);
}

export interface PageAdUnitProps {
	locale: Locale;
	/** The page's own path, with its locale prefix. */
	path: string;
	/** The unit's name on this page, unique on the page: `top`, `after-list`. */
	slotkey: string;
	variant: AdSenseSlotVariant;
}

/** One manual ad unit. It renders nothing on a route without ads. */
export function PageAdUnit({ locale, path, slotkey, variant }: PageAdUnitProps) {
	if (!SLOT_KEY_RE.test(slotkey)) {
		throw new Error(`Ad slot key "${slotkey}" must be lowercase words joined by hyphens`);
	}
	const ads = pageAdSettings(locale, path);
	if (!ads) return null;
	return (
		<AdSenseUnit
			variant={variant}
			client={ads.client}
			slot={SLOT_ID[variant]}
			slotkey={adSlotKey(path, slotkey)}
			label={ads.label}
		/>
	);
}
