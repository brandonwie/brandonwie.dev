import { ConsentSettingsControl } from '@/components/ConsentSettingsControl';
import type { Locale } from '@/i18n/locale';
import * as m from '../paraglide/messages.js';
import { SOCIAL } from '../../../src/lib/seo';

export function PrivacyPage({ locale }: { locale: Locale }) {
	return (
		<article className="prose" style={{ maxWidth: 'var(--measure)' }}>
			<h1 className="text-4xl font-bold tracking-tight">{m.privacy_title({}, { locale })}</h1>
			<p>{m.privacy_reviewed({}, { locale })}</p>
			<h2>{m.privacy_delivery({}, { locale })}</h2>
			<p>{m.privacy_host({}, { locale })}</p>
			<p>
				<a href="https://developers.cloudflare.com/web-analytics/get-started/rum-beacon/">
					{m.privacy_details({}, { locale })}
				</a>
			</p>
			<h2>{m.privacy_preferences({}, { locale })}</h2>
			<p>{m.privacy_settings({}, { locale })}</p>
			<p>{m.privacy_search({}, { locale })}</p>
			<p>
				{m.privacy_comments({}, { locale })}{' '}
				<a href="https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement">
					{m.privacy_github({}, { locale })}
				</a>
			</p>
			<h2>{m.privacy_wire({}, { locale })}</h2>
			<p>{m.privacy_live({}, { locale })}</p>
			<p>{m.privacy_archive({}, { locale })}</p>
			<h2>{m.privacy_ad_title({}, { locale })}</h2>
			<p>{m.privacy_ads({}, { locale })}</p>
			<p>{m.privacy_ads_cookies({}, { locale })}</p>
			<p>{m.privacy_ads_consent({}, { locale })}</p>
			<ConsentSettingsControl label={m.privacy_consent_manage({}, { locale })} />
			<ul>
				<li>
					<a href={`https://policies.google.com/technologies/partner-sites?hl=${locale}`}>
						{m.privacy_google_data({}, { locale })}
					</a>
				</li>
				<li>
					<a href="https://myadcenter.google.com/">{m.privacy_ads_settings({}, { locale })}</a>
				</li>
			</ul>
			<p>
				{m.privacy_contact({}, { locale })} <a href={'mailto:' + SOCIAL.email}>{SOCIAL.email}</a>
			</p>
		</article>
	);
}
