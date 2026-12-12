import { wireCopy } from '@/i18n/copy';
import type { Locale } from '@/i18n/locale';
import { Wire } from './Wire';
import { WireNav } from './WireNav';

/**
 * `/wire` (or `/ko/wire`): the build renders the heading, the explanation and
 * the empty controls. The stories arrive in the browser, so the HTML holds no
 * news.
 */
export function WirePage({ locale }: { locale: Locale }) {
	const copy = wireCopy(locale);

	return (
		<div className="wire">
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
		</div>
	);
}
