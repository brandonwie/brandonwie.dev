import { PageAdUnit, PageAds } from '@/ads/PageAds';
import { AppLink } from '@/components/AppLink';
import { base, postHref } from '@/data/nav';
import { historyCopy } from '@/i18n/history-copy';
import type { Locale } from '@/i18n/locale';
import data from '../../../../src/lib/data/wire-edition.json';
import { isArchive, isEdition } from '../../../../src/lib/wire-archive';
import { WireNav } from './WireNav';
import { ArchiveBrowser } from './ArchiveBrowser';
import { ModelChanges } from './ModelChanges';
import '../../../app/styles/pages/wire-history.css';

export function HistoryPage({
	locale,
	section,
}: {
	locale: Locale;
	section: 'archive' | 'models';
}) {
	const copy = historyCopy(locale);
	const month = data.entries[0].published.slice(0, 7);
	const saved = {
		month,
		months: [month],
		checked: data.checked,
		failed: [],
		entries: data.entries,
	};
	const editions = data.editions.filter(isEdition);
	if (!isArchive(saved) || editions.length !== data.editions.length)
		throw new Error('Invalid AI Wire reference data');
	const news = section === 'archive';
	const path = `${base(locale)}/wire/${section}`;
	// Ads sit in the notes, away from the filters, pickers, table and lists.
	const notesAd = <PageAdUnit locale={locale} path={path} slotkey="notes" variant="display" />;
	return (
		<div className="wire-history">
			<PageAds locale={locale} path={path} />
			<header>
				<p className="eyebrow">{copy.wire}</p>
				<h1>{news ? copy.archiveTitle : copy.modelTitle}</h1>
				<p>{news ? copy.archiveIntro : copy.modelIntro}</p>
			</header>
			<WireNav locale={locale} active={section} />
			<noscript>
				<p>{copy.noScript}</p>
			</noscript>
			{news ? (
				<ArchiveBrowser initial={saved} copy={copy} />
			) : (
				<ModelChanges saved={editions} checked={data.checked} copy={copy} />
			)}
			<div className="wire-history__notes">
				<section className="wire-notes">
					<h2>{news ? copy.methods : copy.explain}</h2>
					{news ? (
						<>
							<p>{copy.limits}</p>
							<p>{copy.matching}</p>
							{notesAd}
							<p>{copy.privacy}</p>
						</>
					) : (
						<>
							<p>{copy.logic}</p>
							{notesAd}
							<p>{copy.scoreNote}</p>
							<p>
								<a className="text-link" href="https://arena.ai/how-it-works">
									{copy.methodLink}
								</a>
								{' · '}
								<a className="text-link" href="https://cscu.cornell.edu/wp-content/uploads/ci.pdf">
									{copy.statistics}
								</a>
							</p>
							<p>
								<a
									className="text-link"
									href="https://huggingface.co/datasets/lmarena-ai/leaderboard-dataset"
								>
									{copy.dataSource}
								</a>
								{' · '}
								<a className="text-link" href="https://creativecommons.org/licenses/by/4.0/">
									{copy.dataLicense}
								</a>
								{' · '}
								<a
									className="text-link"
									href={
										'https://huggingface.co/datasets/lmarena-ai/leaderboard-dataset/tree/' +
										data.revision
									}
								>
									{copy.snapshotDate}
								</a>
								. {copy.adapted}
							</p>
						</>
					)}
				</section>
				<section className="wire-notes">
					<h2>{copy.readMore}</h2>
					<ul>
						{(news
							? [
									['dont-retry-retrieval-diagnose-it', copy.retrieval],
									['rag-hybrid-search-architecture', copy.hybrid],
								]
							: [
									['psi-model-drift-detection', copy.eval],
									['dont-retry-retrieval-diagnose-it', copy.retrieval],
								]
						).map(([slug, title]) => (
							<li key={slug}>
								<AppLink className="text-link" href={postHref(slug, locale)}>
									{title}
								</AppLink>
							</li>
						))}
					</ul>
				</section>
				<PageAdUnit locale={locale} path={path} slotkey="end" variant="display" />
			</div>
		</div>
	);
}
