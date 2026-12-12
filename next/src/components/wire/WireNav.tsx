import { AppLink } from '@/components/AppLink';
import { base } from '@/data/nav';
import type { Locale } from '@/i18n/locale';
import { historyCopy } from '@/i18n/history-copy';
import '../../../app/styles/pages/wire-nav.css';

export function WireNav({
	locale,
	active,
}: {
	locale: Locale;
	active: 'live' | 'archive' | 'models';
}) {
	const copy = historyCopy(locale);
	return (
		<nav className="wire-nav" aria-label={copy.sections}>
			{(['live', 'archive', 'models'] as const).map((section) => (
				<AppLink
					key={section}
					href={base(locale) + '/wire' + (section === 'live' ? '' : '/' + section)}
					aria-current={section === active ? 'page' : undefined}
				>
					{copy[section]}
				</AppLink>
			))}
		</nav>
	);
}
