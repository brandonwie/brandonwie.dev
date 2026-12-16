import * as m from '../paraglide/messages.js';
import type { Locale } from './locale';

/**
 * Locale-resolved UI copy.
 *
 * WHY EVERY CALL PASSES `{ locale }`. Paraglide messages resolve as
 * `experimentalStaticLocale ?? options.locale ?? getLocale()`. Under
 * `output: 'export'` there is no request context and no async local storage, so
 * `getLocale()` cannot know which locale a page is being rendered for — and the
 * compile runs with `--strategy baseLocale`, so it would answer `en` for every
 * page, silently rendering English inside the Korean route group. The route
 * groups already know their locale, so every call site passes it explicitly.
 * That holds for the other modules that read messages too: `graph-copy.ts`,
 * `@/seo/metadata` and `@/content/system-3b`.
 *
 * EDITING A MESSAGE DURING `pnpm dev` REQUIRES A RESTART. The compile step runs
 * once per invocation and there is no watcher, so the dev server sees the
 * compiled output under `src/paraglide/` but never the `messages/*.json` it came
 * from.
 */

/**
 * Locale-resolved copy for the site frame: header, footer, language and theme
 * switches, and the shortcut list. One call site per message, each carrying
 * `{ locale }` for the reason this module's header gives.
 *
 * `nav` is keyed by `NavKey` so `@/data/nav` can stay pure path logic with no
 * message imports. The keys are static property references, not `m[key]`, so
 * every one resolves at build time — the same rule `graph-copy.ts` follows.
 */
export function shellCopy(locale: Locale) {
	return {
		skip: m.skip_to_content({}, { locale }),
		navigation: m.primary_navigation({}, { locale }),
		search: m.search_title({}, { locale }),
		nav: {
			posts: m.nav_posts({}, { locale }),
			wire: m.nav_wire({}, { locale }),
			study: m.nav_study({}, { locale }),
			system: m.nav_system({}, { locale }),
			about: m.nav_about({}, { locale }),
		},
		switchToEnglish: m.language_switch_to_english({}, { locale }),
		switchToKorean: m.language_switch_to_korean({}, { locale }),
		theme: m.theme_toggle({}, { locale }),
		footerNavigation: m.footer_navigation_label({}, { locale }),
		privacy: m.privacy_title({}, { locale }),
		feed: m.social_feed_title({}, { locale }),
		shortcuts: {
			title: m.shortcuts_title({}, { locale }),
			enabled: m.shortcuts_enabled({}, { locale }),
			rows: m.shortcuts_rows({}, { locale }),
			open: m.shortcuts_open({}, { locale }),
			help: m.shortcuts_help({}, { locale }),
			close: m.close({}, { locale }),
		},
	};
}

export type ShellCopy = ReturnType<typeof shellCopy>;

/**
 * Copy for the post index on the home page. The count and tag templates keep
 * their `{…}` slots: the filter fills them in the browser, where the numbers
 * change.
 */
export function indexCopy(locale: Locale) {
	return {
		bio: m.blog_bio({}, { locale }),
		aboutMore: m.about_more({}, { locale }),
		minutes: (minutes: number) => m.minutes_short({ minutes }, { locale }),
		filter: {
			searchLabel: m.search_posts({}, { locale }),
			searchHint: m.search_hint({}, { locale }),
			categories: m.category_filter({}, { locale }),
			all: m.all_categories({}, { locale }),
			count: m.posts_count({ count: '{count}' }, { locale }),
			countFiltered: m.posts_count_filtered({ shown: '{shown}', total: '{total}' }, { locale }),
			none: m.posts_none({}, { locale }),
			searching: m.posts_searching({}, { locale }),
			clear: m.clear_filters({}, { locale }),
			removeTag: m.tag_filter_remove({ tag: '{tag}' }, { locale }),
			fullTextUnavailable: m.full_text_unavailable({}, { locale }),
		},
	};
}

export type IndexCopy = ReturnType<typeof indexCopy>;

/** Copy for a post page. */
export function articleCopy(locale: Locale) {
	return {
		allPosts: m.all_posts({}, { locale }),
		author: m.post_author({}, { locale }),
		published: m.published({}, { locale }),
		updated: m.updated({}, { locale }),
		readingTimeLabel: m.reading_time_label({}, { locale }),
		readingTime: (minutes: number) => m.reading_time({ minutes }, { locale }),
		category: m.category({}, { locale }),
		tags: m.tags({}, { locale }),
		translationNotice: m.translation_notice({}, { locale }),
		viewInEnglish: m.view_in_english({}, { locale }),
		toc: m.on_this_page({}, { locale }),
		readingProgress: m.reading_progress({}, { locale }),
		share: m.share({}, { locale }),
		email: m.email({}, { locale }),
		copyLink: m.copy_link({}, { locale }),
		copied: m.copied({}, { locale }),
		codeCopy: m.code_copy({}, { locale }),
		alsoPublishedOn: m.also_published_on({}, { locale }),
		postNavigation: m.post_navigation({}, { locale }),
		newer: m.newer_post({}, { locale }),
		older: m.older_post({}, { locale }),
		moreIn: (category: string) => m.more_in_category({ category }, { locale }),
		comments: m.comments_title({}, { locale }),
		advertisement: m.ad_label({}, { locale }),
	};
}

export type ArticleCopy = ReturnType<typeof articleCopy>;

export function systemCopy(locale: Locale) {
	return {
		pageTitle: `${m.system_index_title({}, { locale })} | Brandon Wie`,
		pageDescription: m.system_3b_meta_description({}, { locale }),
		subtitle: m.system_3b_subtitle({}, { locale }),
		title: m.system_index_title({}, { locale }),
		indexIntro: m.system_3b_index_intro({}, { locale }),
		openHub: m.system_3b_open_hub({}, { locale }),
	};
}

export type SystemCopy = ReturnType<typeof systemCopy>;

/**
 * Copy for the AI wire page. `live` goes to the client component as plain
 * strings; a `{…}` slot is filled in the browser, where the value changes.
 * A counted phrase carries its singular form too, as `one`.
 */
export function wireCopy(locale: Locale) {
	return {
		eyebrow: m.wire_eyebrow({}, { locale }),
		title: m.wire_title({}, { locale }),
		lede: m.wire_lede({}, { locale }),
		noscript: m.wire_noscript({}, { locale }),
		/** `sources` keeps a `{count}` slot for the number of Bluesky accounts. */
		about: {
			title: m.wire_about_title({}, { locale }),
			sources: m.wire_about_sources({ count: '{count}' }, { locale }),
			timing: m.wire_about_timing({}, { locale }),
			order: m.wire_about_order({}, { locale }),
			spiral: m.wire_about_spiral({}, { locale }),
			limits: m.wire_about_limits({}, { locale }),
			history: m.wire_about_history({}, { locale }),
		},
		live: {
			loading: m.wire_loading({}, { locale }),
			spiralLabel: m.wire_spiral_label({}, { locale }),
			spiralDescription: m.wire_spiral_desc({ count: '{count}' }, { locale }),
			legend: m.wire_legend({}, { locale }),
			now: m.wire_now({}, { locale }),
			stories: {
				one: m.wire_stories_one({ count: '{count}' }, { locale }),
				other: m.wire_stories({ count: '{count}' }, { locale }),
			},
			state: {
				open: m.wire_live({}, { locale }),
				connecting: m.wire_connecting({}, { locale }),
				retrying: m.wire_connecting({}, { locale }),
				off: m.wire_polling({}, { locale }),
				paused: m.wire_paused({}, { locale }),
			},
			pause: m.wire_pause({}, { locale }),
			resume: m.wire_resume({}, { locale }),
			replay: m.wire_replay({}, { locale }),
			stop: m.wire_stop({}, { locale }),
			sourcesLabel: m.wire_sources_label({}, { locale }),
			all: m.wire_all({}, { locale }),
			source: {
				papers: m.wire_source_papers({}, { locale }),
				models: m.wire_source_models({}, { locale }),
				hn: m.wire_source_hn({}, { locale }),
				bsky: m.wire_source_bsky({}, { locale }),
			},
			heat: {
				papers: {
					one: m.wire_upvotes_one({ count: '{count}' }, { locale }),
					other: m.wire_upvotes({ count: '{count}' }, { locale }),
				},
				models: {
					one: m.wire_likes_one({ count: '{count}' }, { locale }),
					other: m.wire_likes({ count: '{count}' }, { locale }),
				},
				hn: {
					one: m.wire_points_one({ count: '{count}' }, { locale }),
					other: m.wire_points({ count: '{count}' }, { locale }),
				},
				bsky: {
					one: m.wire_reactions_one({ count: '{count}' }, { locale }),
					other: m.wire_reactions({ count: '{count}' }, { locale }),
				},
			},
			topics: m.wire_topics({}, { locale }),
			newCount: m.wire_new({ count: '{count}' }, { locale }),
			showNew: m.wire_show_new({}, { locale }),
			newAnnounce: m.wire_new_announce({ count: '{count}' }, { locale }),
			today: m.wire_today({}, { locale }),
			yesterday: m.wire_yesterday({}, { locale }),
			echo: m.wire_echo({ source: '{source}' }, { locale }),
			newTab: m.wire_new_tab({}, { locale }),
			empty: m.wire_empty({}, { locale }),
			down: m.wire_down({}, { locale }),
			downPaused: m.wire_down_paused({}, { locale }),
			error: m.wire_error({ source: '{source}', reason: '{reason}', time: '{time}' }, { locale }),
			errorPaused: m.wire_error_paused({ source: '{source}', reason: '{reason}' }, { locale }),
			partial: m.wire_partial(
				{ source: '{source}', failed: '{failed}', total: '{total}' },
				{ locale },
			),
			reason: {
				network: m.wire_reason_network({}, { locale }),
				timeout: m.wire_reason_timeout({}, { locale }),
				format: m.wire_reason_format({}, { locale }),
				http: m.wire_reason_http({ status: '{status}' }, { locale }),
			},
			cached: m.wire_cached({}, { locale }),
			streamOff: m.wire_stream_off({ reason: '{reason}' }, { locale }),
			streamOffPaused: m.wire_stream_off_paused({ reason: '{reason}' }, { locale }),
			notices: {
				one: m.wire_notices_one({ count: '{count}' }, { locale }),
				other: m.wire_notices({ count: '{count}' }, { locale }),
			},
			credits: m.wire_credits({}, { locale }),
		},
	};
}

export type WireCopy = ReturnType<typeof wireCopy>['live'];
