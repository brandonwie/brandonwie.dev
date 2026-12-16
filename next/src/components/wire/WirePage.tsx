import { PageAdUnit, PageAds } from '@/ads/PageAds';
import { base } from '@/data/nav';
import { wireCopy } from '@/i18n/copy';
import type { Locale } from '@/i18n/locale';
import { BLUESKY_ACCOUNTS } from '@/wire/accounts';
import { Wire } from './Wire';
import { WireNav } from './WireNav';

/**
 * `/wire` (or `/ko/wire`): the build renders the heading, the explanation,
 * the empty controls and the notes. The stories arrive in the browser, so the
 * HTML holds no news.
 */
export function WirePage({ locale }: { locale: Locale }) {
	const copy = wireCopy(locale);
	const path = `${base(locale)}/wire`;
	const about = copy.about;

	return (
		<div className="wire">
			<PageAds locale={locale} path={path} />
			<header className="wire__head">
				<p className="eyebrow">{copy.eyebrow}</p>
				<h1>{copy.title}</h1>
				<p className="wire__lede">{copy.lede}</p>
			</header>
			<WireNav locale={locale} active="live" />
			<noscript>
				<p className="wire__empty">{copy.noscript}</p>
			</noscript>
			<Wire locale={locale} copy={copy.live} />
			{/* Outside <Wire>: a poll, a pause, a replay or new stories never render
			    the ad unit again, so it asks for one ad per page view. */}
			<section className="wire__about">
				<h2>{about.title}</h2>
				<p>{about.sources.replace('{count}', String(BLUESKY_ACCOUNTS.length))}</p>
				<p>{about.timing}</p>
				<p>{about.order}</p>
				<p>{about.spiral}</p>
				<PageAdUnit locale={locale} path={path} slotkey="notes" variant="display" />
				<p>{about.limits}</p>
				<p>{about.history}</p>
			</section>
		</div>
	);
}
