import { Fragment } from 'react';

import { PageAdUnit, PageAds } from '@/ads/PageAds';
import { AppLink } from '@/components/AppLink';
import { IndexAdSlot, IndexAds } from '@/components/IndexAds';
import { PostFilter } from '@/components/PostFilter';
import { formatMonthDay } from '@/content/date';
import { listPosts, type LocalizedPost } from '@/content/post-list';
import { titleNodes } from '@/content/title';
import { base, postHref } from '@/data/nav';
import { indexCopy } from '@/i18n/copy';
import { historyCopy } from '@/i18n/history-copy';
import type { Locale } from '@/i18n/locale';
import { homeJsonLd } from '@/seo/metadata';
import { SITE_NAME } from '../../../src/lib/seo';

import '../../app/styles/pages/index.css';

/** Posts grouped by publish year, newest year first. The input is already newest first. */
function byYear(posts: LocalizedPost[]): Array<[year: string, posts: LocalizedPost[]]> {
	const groups = new Map<string, LocalizedPost[]>();
	for (const post of posts) {
		const year = post.date.slice(0, 4);
		groups.set(year, [...(groups.get(year) ?? []), post]);
	}
	return Array.from(groups);
}

/**
 * The units inside the list, each after a row counted from the top of the
 * whole list. A unit ends its `<ol>`, and the rows go on in a new one after it.
 */
const LIST_UNITS = [
	{ afterRow: 25, slotkey: 'list-first' },
	{ afterRow: 90, slotkey: 'list-second' },
] as const;

interface RowRun {
	/** Rows of this year before the run. */
	from: number;
	posts: LocalizedPost[];
	/** The unit after the run. */
	unit?: (typeof LIST_UNITS)[number];
}

/**
 * One year's rows, cut after each row that a list unit follows. `before` is the
 * number of rows in earlier years. A unit at or past the last row of the list is
 * left out: the end unit stands there, and two units need rows between them.
 */
function rowRuns(posts: LocalizedPost[], before: number, total: number): RowRun[] {
	const runs: RowRun[] = [];
	let from = 0;
	for (const unit of LIST_UNITS) {
		const at = unit.afterRow - before;
		if (at <= from || at > posts.length || unit.afterRow >= total) continue;
		runs.push({ from, posts: posts.slice(from, at), unit });
		from = at;
	}
	if (from < posts.length) runs.push({ from, posts: posts.slice(from) });
	return runs;
}

/** Categories with their post counts, most posts first. */
function categoryCounts(posts: LocalizedPost[]): Array<{ name: string; count: number }> {
	const counts = new Map<string, number>();
	for (const { frontmatter } of posts) {
		counts.set(frontmatter.category, (counts.get(frontmatter.category) ?? 0) + 1);
	}
	return Array.from(counts, ([name, count]) => ({ name, count })).sort(
		(a, b) => b.count - a.count || a.name.localeCompare(b.name),
	);
}

/**
 * The home page: every post as one row, grouped by year.
 *
 * The rows are server-rendered once and `PostFilter` hides the ones that do not
 * match, so the list is never sent a second time as component props. The data
 * attributes on each row are what the filter reads.
 */
export function PostIndex({ locale }: { locale: Locale }) {
	const copy = indexCopy(locale);
	const wire = historyCopy(locale);
	const posts = listPosts(locale);
	const path = base(locale) || '/';

	const years: Array<{ year: string; runs: RowRun[] }> = [];
	let before = 0;
	for (const [year, group] of byYear(posts)) {
		years.push({ year, runs: rowRuns(group, before, posts.length) });
		before += group.length;
	}

	const row = (post: LocalizedPost) => (
		<li
			key={post.slug}
			data-post={post.slug}
			data-category={post.frontmatter.category}
			data-tags={`,${post.frontmatter.tags.join(',')},`}
		>
			<AppLink
				className="index__row"
				href={postHref(post.slug, locale)}
				lang={post.lang === locale ? undefined : post.lang}
				data-row
			>
				<time dateTime={post.date}>{formatMonthDay(post.date, locale)}</time>
				<span className="index__title" data-title>
					{titleNodes(post.frontmatter.title)}
				</span>
				<span className="index__meta">
					<span className="index__category">{post.frontmatter.category}</span>
					<span>{copy.minutes(post.readingTime)}</span>
				</span>
			</AppLink>
		</li>
	);

	return (
		<div className="index">
			<script type="application/ld+json" dangerouslySetInnerHTML={{ __html: homeJsonLd(locale) }} />
			<PageAds locale={locale} path={path} />
			<header className="index__head">
				<h1>{SITE_NAME}</h1>
				<div className="index__intro">
					<p>{copy.bio}</p>{' '}
					<AppLink className="text-link" href={`${base(locale)}/about`}>
						{copy.aboutMore}
					</AppLink>
				</div>
				<div className="index__wire">
					<AppLink className="text-link" href={base(locale) + '/wire/archive'}>
						{wire.indexLink}
					</AppLink>
					<AppLink className="text-link" href={base(locale) + '/wire/models'}>
						{wire.indexModels}
					</AppLink>
				</div>
			</header>

			<IndexAds>
				<PostFilter
					locale={locale}
					total={posts.length}
					categories={categoryCounts(posts)}
					copy={copy.filter}
				/>

				<div id="post-list" className="index__list">
					{years.map(({ year, runs }) => (
						<section key={year} data-year={year} aria-labelledby={`year-${year}`}>
							<h2 id={`year-${year}`} className="index__year">
								{year}
							</h2>
							{/* One grid cell beside the year on wide screens, however many lists it holds. */}
							<div>
								{runs.map(({ from, posts: run, unit }) => (
									<Fragment key={from}>
										<ol start={from > 0 ? from + 1 : undefined}>{run.map(row)}</ol>
										{unit ? (
											<IndexAdSlot>
												<PageAdUnit
													locale={locale}
													path={path}
													slotkey={unit.slotkey}
													variant="display"
												/>
											</IndexAdSlot>
										) : null}
									</Fragment>
								))}
							</div>
						</section>
					))}
				</div>

				<IndexAdSlot>
					<PageAdUnit locale={locale} path={path} slotkey="list-end" variant="multiplex" />
				</IndexAdSlot>
			</IndexAds>
		</div>
	);
}
