/**
 * Unit tests for Google AdSense publisher-ID derivation, the ad route allowlist
 * and its navigation rule, the page ad components, EN/KO ad-density scaling
 * (<= 25% mobile safety margin), and AST block protection (code blocks, Mermaid
 * diagrams, tables, blockquotes, lists, headings, and colon lead-ins).
 *
 * Run: pnpm exec tsx --test next/src/ads/adsense.test.ts. `pnpm test:scripts`
 * runs this suite in CI and `.husky/pre-push`, after the build has compiled the
 * Paraglide messages that the component tests import.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import matter from 'gray-matter';
import type { Element, Root as HastRoot } from 'hast';
import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import remarkGfm from 'remark-gfm';
import remarkParse from 'remark-parse';
import remarkRehype from 'remark-rehype';
import { unified } from 'unified';
import { SKIP, visit } from 'unist-util-visit';

import { remarkMermaidNode } from '../markdown/plugins/remark-mermaid-node';
import budget from './ad-budget.json';
import { adSlotKey, isAdEligibleRoute, routeLocale, shouldUseFullNavigation } from './ad-routes';
import { slotStatusOf } from './ad-status';
import {
	ADSENSE_SLOTS,
	adSenseScriptUrl,
	isAdEligibleRoute as configRouteGate,
	parseAdSenseClientId,
	readAdSenseClientId,
} from './adsense-config';
import {
	AD_MOBILE_HEIGHT_PX,
	MAX_IN_ARTICLE_SLOTS,
	MAX_MOBILE_AD_DENSITY,
	injectArticleAds,
	planArticleAds,
} from './article-ad-plan';

// tsx compiles the components with the root tsconfig, which sets no JSX
// runtime, so their JSX calls the global `React.createElement`.
Object.assign(globalThis, { React });

/** Mirror the production remark/rehype structure (minus Shiki highlighting) for fast AST tests. */
async function markdownToHast(markdown: string): Promise<HastRoot> {
	const processor = unified()
		.use(remarkParse)
		.use(remarkMermaidNode)
		.use(remarkGfm, { singleTilde: false })
		.use(remarkRehype, { allowDangerousHtml: false })
		.use(() => (tree: HastRoot) => {
			visit(tree, 'element', (node, index, parent) => {
				if (node.tagName !== 'pre' || !parent || index === undefined) return;
				const frame: Element = {
					type: 'element',
					tagName: 'figure',
					properties: { className: ['code'] },
					children: [
						{
							type: 'element',
							tagName: 'figcaption',
							properties: {},
							children: [{ type: 'text', value: 'ts' }],
						},
						node,
					],
				};
				parent.children[index] = frame;
				return SKIP;
			});
		});

	return (await processor.run(processor.parse(markdown))) as HastRoot;
}

function makeEnParagraph(words: number): string {
	const base =
		'Distributed systems require careful timeout budgets retry jitter circuit breakers and clear telemetry across service boundaries';
	const tokens = base.split(' ');
	const out: string[] = [];
	for (let i = 0; i < words; i++) out.push(tokens[i % tokens.length]);
	return `${out.join(' ')}.`;
}

function makeKoParagraph(hangulTarget: number): string {
	const sentence = '분산시스템에서는요청지연과재시도전략그리고관측가능성을함께설계해야합니다';
	let out = '';
	while (out.length < hangulTarget) out += `${sentence} `;
	return `${out.slice(0, hangulTarget).trim()}.`;
}

function makeEnArticle(sectionCount: number, wordsPerSection: number, introWords = 90): string {
	const parts: string[] = [makeEnParagraph(introWords)];
	for (let i = 1; i <= sectionCount; i++) {
		parts.push(`## Section ${i}`);
		const half = Math.max(40, Math.floor(wordsPerSection / 2));
		parts.push(makeEnParagraph(half));
		parts.push(makeEnParagraph(wordsPerSection - half));
	}
	return parts.join('\n\n');
}

function makeKoArticle(sectionCount: number, hangulPerSection: number, introHangul = 220): string {
	const parts: string[] = [makeKoParagraph(introHangul)];
	for (let i = 1; i <= sectionCount; i++) {
		parts.push(`## 섹션 ${i}`);
		const half = Math.max(100, Math.floor(hangulPerSection / 2));
		parts.push(makeKoParagraph(half));
		parts.push(makeKoParagraph(hangulPerSection - half));
	}
	return parts.join('\n\n');
}

// --- 1. Publisher ID derivation from public/ads.txt ---

test('derives and validates ca-pub client ID from the repository public/ads.txt', () => {
	const clientId = readAdSenseClientId();
	assert.equal(clientId, 'ca-pub-7021362685722498');
	assert.equal(
		adSenseScriptUrl(clientId),
		'https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=ca-pub-7021362685722498',
	);
});

test('parseAdSenseClientId handles comments, whitespace, casing, and duplicate identical lines', () => {
	const raw = [
		'# Seller authorization file',
		'',
		'  GOOGLE.COM , pub-1234567890123456 , direct , f08c47fec0942fa0 # primary',
		'google.com, pub-1234567890123456, DIRECT, f08c47fec0942fa0',
		'example.com, 99999, RESELLER',
	].join('\n');
	assert.equal(parseAdSenseClientId(raw), 'ca-pub-1234567890123456');
});

test('parseAdSenseClientId rejects missing, reseller-only, malformed, or conflicting IDs', () => {
	assert.throws(() => parseAdSenseClientId(''), /No valid/);
	assert.throws(
		() => parseAdSenseClientId('google.com, pub-1234567890123456, RESELLER, f08c47fec0942fa0'),
		/No valid/,
	);
	assert.throws(
		() => parseAdSenseClientId('google.com, pub-123, DIRECT, f08c47fec0942fa0'),
		/Invalid Google AdSense publisher ID/,
	);
	assert.throws(
		() =>
			parseAdSenseClientId(
				[
					'google.com, pub-1234567890123456, DIRECT, f08c47fec0942fa0',
					'google.com, pub-9999999999999999, DIRECT, f08c47fec0942fa0',
				].join('\n'),
			),
		/Conflicting/,
	);
});

// --- 2. Ad route allowlist, navigation rule and page components ---

/** Every route the shared brief lists, by whether it may carry ads. */
const AD_PAGES = [
	'/',
	'/posts/redis-caching-patterns',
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
const AD_FREE_PAGES = [
	'/system',
	'/privacy',
	'/feed',
	'/talks',
	'/talks/my-career',
	'/posts',
	'/posts/redis-caching-patterns.md',
	'/posts/a/b',
	'/study/unknown-course',
	'/system/b3/adr',
	'/wire/archive/2026',
	'/rss.xml',
	'/llms.txt',
	'/sitemap.xml',
	'/404',
	'/_not-found',
	'/not-found',
	'/new-route',
	'/koala',
];

function inLocale(path: string, locale: 'en' | 'ko'): string {
	if (locale === 'en') return path;
	return path === '/' ? '/ko' : `/ko${path}`;
}

test('isAdEligibleRoute allows exactly the listed routes in both locales', () => {
	for (const locale of ['en', 'ko'] as const) {
		for (const page of AD_PAGES) {
			const path = inLocale(page, locale);
			assert.equal(isAdEligibleRoute(path), true, `expected eligible: ${path}`);
		}
		for (const page of AD_FREE_PAGES) {
			const path = inLocale(page, locale);
			assert.equal(isAdEligibleRoute(path), false, `expected ad-free: ${path}`);
		}
	}
	assert.equal(configRouteGate, isAdEligibleRoute, 'adsense-config re-exports the one gate');
});

test('isAdEligibleRoute ignores query, hash and a trailing slash, and rejects other sites', () => {
	for (const path of [
		'/?tag=ai',
		'/ko?category=process#search',
		'/ko/',
		'/wire/',
		'/ko/wire/models/',
		'/posts/redis-caching-patterns?utm=test#section',
		'/ko/posts/uv-lock-best-practice/#top',
		'/about#projects',
	]) {
		assert.equal(isAdEligibleRoute(path), true, `expected eligible: ${path}`);
	}
	for (const path of [
		'',
		'wire',
		'https://brandonwie.dev/wire',
		'//brandonwie.dev/wire',
		'mailto:someone@example.com',
		'/privacy?from=/wire',
		'/feed/',
		'/ko/privacy#ads',
		'/posts/',
		'/ko/posts/',
	]) {
		assert.equal(isAdEligibleRoute(path), false, `expected ad-free: ${path}`);
	}
});

test('shouldUseFullNavigation reloads only from an ad page to an ad-free page', () => {
	for (const locale of ['en', 'ko'] as const) {
		for (const from of AD_PAGES) {
			for (const to of AD_FREE_PAGES) {
				assert.equal(
					shouldUseFullNavigation(inLocale(from, locale), inLocale(to, locale)),
					true,
					`${from} -> ${to} (${locale})`,
				);
			}
			for (const to of AD_PAGES) {
				assert.equal(
					shouldUseFullNavigation(inLocale(from, locale), inLocale(to, locale)),
					false,
					`${from} -> ${to} (${locale}) stays a client navigation`,
				);
			}
		}
		for (const from of AD_FREE_PAGES) {
			for (const to of [...AD_PAGES, ...AD_FREE_PAGES]) {
				assert.equal(
					shouldUseFullNavigation(inLocale(from, locale), inLocale(to, locale)),
					false,
					`${from} -> ${to} (${locale}) loads no script to leave behind`,
				);
			}
		}
	}
	assert.equal(shouldUseFullNavigation('/ko/wire', '/ko/privacy?x=1'), true);
	assert.equal(shouldUseFullNavigation('/ko/wire/', '/ko?tag=ai'), false);
	assert.equal(shouldUseFullNavigation('/wire', 'https://example.com/'), true);
});

test('a Korean post link marked lang="en" serves the English body, so it reloads', () => {
	const from = '/ko';
	assert.equal(shouldUseFullNavigation(from, '/ko/posts/untranslated', 'en'), true);
	assert.equal(shouldUseFullNavigation(from, '/ko/posts/translated', 'ko'), false);
	assert.equal(shouldUseFullNavigation(from, '/ko/posts/translated', null), false);
	assert.equal(shouldUseFullNavigation('/posts/a', '/posts/b', 'en'), false);
	assert.equal(shouldUseFullNavigation('/ko/privacy', '/ko/posts/untranslated', 'en'), false);
});

test('adSlotKey names one unit per page and locale', () => {
	assert.equal(routeLocale('/ko/wire?x=1'), 'ko');
	assert.equal(routeLocale('/wire'), 'en');
	assert.equal(routeLocale('https://example.com/'), null);
	const keys = new Set<string>();
	for (const locale of ['en', 'ko'] as const) {
		for (const page of AD_PAGES) keys.add(adSlotKey(inLocale(page, locale), 'top'));
	}
	assert.equal(keys.size, AD_PAGES.length * 2, 'no two pages share a key');
	assert.equal(adSlotKey('/', 'top'), '/#top');
	assert.equal(adSlotKey('/ko', 'top'), '/ko#top');
	assert.equal(adSlotKey('/ko/', 'top'), '/ko#top');
	assert.equal(adSlotKey('/ko/wire/?q=1', 'after-list'), '/ko/wire#after-list');
	assert.throws(() => adSlotKey('wire', 'top'), /Not a site path/);
});

test('the layout check and the planner read one height budget', () => {
	assert.equal(AD_MOBILE_HEIGHT_PX.display, budget.mobileUnitHeightPx.display);
	assert.equal(AD_MOBILE_HEIGHT_PX.inArticle, budget.mobileUnitHeightPx['in-article']);
	assert.equal(AD_MOBILE_HEIGHT_PX.multiplex, budget.mobileUnitHeightPx.multiplex);
	assert.equal(MAX_MOBILE_AD_DENSITY, budget.maxMobileDensity);
});

test('PageAds and PageAdUnit render the loader, the lifecycle and one unit on ad routes only', async () => {
	const { PageAdUnit, PageAds } = await import('./PageAds');
	const clientId = readAdSenseClientId();
	const render = (element: React.ReactElement) => renderToStaticMarkup(element);

	for (const locale of ['en', 'ko'] as const) {
		const path = inLocale('/wire', locale);
		const loader = render(React.createElement(PageAds, { locale, path }));
		assert.equal(loader.match(/<script/g)?.length, 1, loader);
		assert.match(loader, /async=""/);
		assert.ok(loader.includes(`src="${adSenseScriptUrl(clientId)}"`), loader);
		assert.match(loader, /crossorigin="anonymous"/i);

		for (const [variant, slot] of [
			['display', ADSENSE_SLOTS.display],
			['in-article', ADSENSE_SLOTS.inArticle],
			['multiplex', ADSENSE_SLOTS.multiplex],
		] as const) {
			const unit = render(
				React.createElement(PageAdUnit, { locale, path, slotkey: 'after-list', variant }),
			);
			assert.equal(unit.match(/class="ad-slot /g)?.length, 1, unit);
			assert.ok(unit.includes(`data-ad-unit="${variant}"`), unit);
			assert.ok(unit.includes(`data-ad-key="${path}#after-list"`), unit);
			assert.ok(unit.includes('data-ad-state="pending"'), unit);
			assert.ok(unit.includes('data-print-hide="true"'), unit);
			assert.ok(unit.includes('data-pagefind-ignore="true"'), unit);
			assert.ok(unit.includes(`data-ad-client="${clientId}"`), unit);
			assert.ok(unit.includes(`data-ad-slot="${slot}"`), unit);
			assert.ok(unit.includes(locale === 'ko' ? '>광고<' : '>Advertisements<'), unit);
			assert.equal(unit.includes('data-full-width-responsive="true"'), false, unit);
			if (variant === 'display') assert.ok(unit.includes('data-full-width-responsive="false"'));
		}
	}

	for (const locale of ['en', 'ko'] as const) {
		for (const page of AD_FREE_PAGES) {
			const path = inLocale(page, locale);
			assert.equal(render(React.createElement(PageAds, { locale, path })), '', path);
			assert.equal(
				render(
					React.createElement(PageAdUnit, { locale, path, slotkey: 'top', variant: 'display' }),
				),
				'',
				path,
			);
		}
	}

	assert.throws(
		() => render(React.createElement(PageAds, { locale: 'ko', path: '/wire' })),
		/not a page of the ko locale/,
	);
	assert.throws(
		() =>
			render(
				React.createElement(PageAdUnit, {
					locale: 'en',
					path: '/wire',
					slotkey: 'Top Slot',
					variant: 'display',
				}),
			),
		/lowercase words joined by hyphens/,
	);
});

test('only an unfilled answer leaves a slot empty', () => {
	assert.equal(slotStatusOf(null), null, 'no answer yet');
	assert.equal(slotStatusOf(''), null, 'no answer yet');
	assert.equal(slotStatusOf('filled'), 'filled');
	assert.equal(slotStatusOf('unfilled'), 'unfilled');
	assert.equal(slotStatusOf('unfill-optimized'), 'filled', 'AdSense put suggestions in the unit');
	assert.equal(slotStatusOf('some-later-status'), 'filled', 'an unknown answer gets the frame');
});

// --- 3. EN and KO ad-density scaling & <= 25% mobile safety margin ---

test('scales ad slots safely across short, medium, and long English articles', async () => {
	const veryShort = planArticleAds(await markdownToHast(makeEnArticle(2, 90, 60)));
	assert.equal(veryShort.includeDisplay, false);
	assert.equal(veryShort.inArticleCount, 0);
	assert.equal(veryShort.includeMultiplex, false);
	assert.equal(veryShort.estimatedMobileDensity, 0);

	const short = planArticleAds(await markdownToHast(makeEnArticle(3, 120, 80)));
	assert.equal(short.includeDisplay, false);
	assert.equal(short.inArticleCount, 0);
	assert.equal(short.includeMultiplex, true);
	assert.ok(short.estimatedMobileDensity <= MAX_MOBILE_AD_DENSITY);

	const medium = planArticleAds(await markdownToHast(makeEnArticle(5, 190, 100)));
	assert.equal(medium.includeDisplay, true);
	assert.equal(medium.inArticleCount, 1);
	assert.equal(medium.includeMultiplex, true);
	assert.ok(medium.estimatedMobileDensity <= MAX_MOBILE_AD_DENSITY);

	const mediumLong = planArticleAds(await markdownToHast(makeEnArticle(7, 230, 110)));
	assert.equal(mediumLong.includeDisplay, true);
	assert.equal(mediumLong.inArticleCount, 2);
	assert.equal(mediumLong.includeMultiplex, true);
	assert.ok(mediumLong.estimatedMobileDensity <= MAX_MOBILE_AD_DENSITY);

	const longGuide = planArticleAds(await markdownToHast(makeEnArticle(14, 280, 120)));
	assert.equal(longGuide.includeDisplay, true);
	assert.ok(
		longGuide.inArticleCount >= 4 && longGuide.inArticleCount <= MAX_IN_ARTICLE_SLOTS,
		`expected 4..${MAX_IN_ARTICLE_SLOTS} in-article slots, got ${longGuide.inArticleCount}`,
	);
	assert.equal(longGuide.includeMultiplex, true);
	assert.ok(longGuide.estimatedMobileDensity <= MAX_MOBILE_AD_DENSITY);
});

test('scales ad slots equitably across short, medium, and long Korean articles', async () => {
	const veryShortKo = planArticleAds(await markdownToHast(makeKoArticle(2, 220, 140)));
	assert.equal(veryShortKo.includeDisplay, false);
	assert.equal(veryShortKo.inArticleCount, 0);
	assert.equal(veryShortKo.includeMultiplex, false);
	assert.equal(veryShortKo.estimatedMobileDensity, 0);

	const shortKo = planArticleAds(await markdownToHast(makeKoArticle(3, 320, 200)));
	assert.equal(shortKo.includeDisplay, false);
	assert.equal(shortKo.inArticleCount, 0);
	assert.equal(shortKo.includeMultiplex, true);
	assert.ok(shortKo.estimatedMobileDensity <= MAX_MOBILE_AD_DENSITY);

	const mediumKo = planArticleAds(await markdownToHast(makeKoArticle(5, 500, 260)));
	assert.equal(mediumKo.includeDisplay, true);
	assert.equal(mediumKo.inArticleCount, 1);
	assert.equal(mediumKo.includeMultiplex, true);
	assert.ok(mediumKo.estimatedMobileDensity <= MAX_MOBILE_AD_DENSITY);

	const mediumLongKo = planArticleAds(await markdownToHast(makeKoArticle(7, 620, 260)));
	assert.equal(mediumLongKo.includeDisplay, true);
	assert.equal(mediumLongKo.inArticleCount, 2);
	assert.equal(mediumLongKo.includeMultiplex, true);
	assert.ok(mediumLongKo.estimatedMobileDensity <= MAX_MOBILE_AD_DENSITY);

	const longKo = planArticleAds(await markdownToHast(makeKoArticle(14, 760, 280)));
	assert.equal(longKo.includeDisplay, true);
	assert.ok(
		longKo.inArticleCount >= 4 && longKo.inArticleCount <= MAX_IN_ARTICLE_SLOTS,
		`expected 4..${MAX_IN_ARTICLE_SLOTS} KO in-article slots, got ${longKo.inArticleCount}`,
	);
	assert.equal(longKo.includeMultiplex, true);
	assert.ok(longKo.estimatedMobileDensity <= MAX_MOBILE_AD_DENSITY);
});

// --- 4. Protection of code blocks, Mermaid diagrams, tables, blockquotes, lists, headings, intro ---

test('never inserts ads inside protected blocks, above intro, after headings, or after colon lead-ins', async () => {
	const richMarkdown = [
		makeEnParagraph(95),
		'',
		'## Architecture Overview',
		'',
		'Here is the request pipeline:',
		'',
		'```mermaid',
		'flowchart LR',
		'  A[Client] --> B[Gateway]',
		'  B --> C[Worker]',
		'```',
		'',
		makeEnParagraph(180),
		'',
		'Use this configuration:',
		'',
		'```typescript',
		'export const config = {',
		'  retries: 3,',
		'  timeoutMs: 2500,',
		'};',
		'```',
		'',
		'## Comparison Table',
		'',
		makeEnParagraph(160),
		'',
		'Key metrics below:',
		'',
		'| Strategy | Latency | Throughput |',
		'| --- | --- | --- |',
		'| Direct | 12ms | 1000 rps |',
		'| Pooled | 4ms | 4500 rps |',
		'',
		'> Important callout quote that must never be split or interrupted by an ad unit.',
		'> Second line of the same blockquote.',
		'',
		'## Checklist and Steps',
		'',
		makeEnParagraph(190),
		'',
		'Follow these steps:',
		'',
		'- First checklist item with explanation and detail',
		'- Second checklist item with explanation and detail',
		'- Third checklist item with explanation and detail',
		'',
		'1. Ordered step one',
		'2. Ordered step two',
		'',
		'## Production Rollout',
		'',
		makeEnParagraph(240),
		'',
		makeEnParagraph(240),
		'',
		'## Post-Deployment Verification',
		'',
		makeEnParagraph(240),
		'',
		makeEnParagraph(220),
	].join('\n');

	const hast = await markdownToHast(richMarkdown);
	const plan = injectArticleAds(hast, {
		slug: 'en-rich-sample',
		clientId: 'ca-pub-7021362685722498',
		label: 'Advertisement',
	});

	assert.equal(plan.includeDisplay, true);
	assert.ok(plan.inArticleCount >= 1);
	assert.ok(plan.estimatedMobileDensity <= MAX_MOBILE_AD_DENSITY);

	const protectedContainers = new Set([
		'figure',
		'pre',
		'code',
		'mermaid-diagram',
		'table',
		'blockquote',
		'ul',
		'ol',
		'h1',
		'h2',
		'h3',
		'h4',
		'h5',
		'h6',
	]);

	// Verify ZERO <article-ad-slot> elements appear nested inside any container element.
	let adCountAnywhere = 0;
	visit(hast, 'element', (node, _index, parent) => {
		if (node.tagName === 'article-ad-slot') {
			adCountAnywhere += 1;
			assert.equal(parent, hast, 'article-ad-slot must be a direct top-level child of HAST root');
		}
		if (protectedContainers.has(node.tagName)) {
			visit(node, 'element', (descendant) => {
				assert.notEqual(
					descendant.tagName,
					'article-ad-slot',
					`found ad slot nested inside <${node.tagName}>`,
				);
			});
		}
	});
	assert.equal(adCountAnywhere, plan.inlineAds.length);

	// Verify top-level adjacency invariants.
	const topElements = hast.children.filter((c): c is Element => c.type === 'element');
	let seenParagraph = false;
	for (let i = 0; i < topElements.length; i++) {
		const el = topElements[i];
		if (el.tagName === 'p') seenParagraph = true;
		if (el.tagName !== 'article-ad-slot') continue;

		assert.ok(seenParagraph, 'ad slot must never appear before the first intro paragraph');
		assert.ok(i > 0 && i < topElements.length - 1, 'inline ad must sit between content elements');

		const prev = topElements[i - 1];
		const next = topElements[i + 1];
		assert.ok(!/^h[1-6]$/.test(prev.tagName), `ad slot must not follow <${prev.tagName}>`);
		assert.notEqual(prev.tagName, 'article-ad-slot', 'ad slots must not be consecutive');
		assert.notEqual(next.tagName, 'article-ad-slot', 'ad slots must not be consecutive');

		if (prev.tagName === 'p' && protectedContainers.has(next.tagName)) {
			const prevText = prev.children
				.map((c) => (c.type === 'text' ? c.value : ''))
				.join('')
				.trim();
			assert.ok(
				!/[:：]$/.test(prevText),
				`ad slot must not split colon lead-in "${prevText}" from <${next.tagName}>`,
			);
		}
	}
});

test('handles articles starting directly with <h2> without placing Slot A above the opening paragraph', async () => {
	const noPreH2Intro = [
		'## Background',
		'',
		makeEnParagraph(120),
		'',
		'## Deep Dive',
		'',
		makeEnParagraph(260),
		'',
		'## Benchmarks',
		'',
		makeEnParagraph(260),
		'',
		'## Summary',
		'',
		makeEnParagraph(220),
	].join('\n');

	const hast = await markdownToHast(noPreH2Intro);
	const plan = injectArticleAds(hast, {
		slug: 'en-h2-first',
		clientId: 'ca-pub-7021362685722498',
		label: 'Advertisement',
	});

	assert.equal(plan.includeDisplay, true);
	const topElements = hast.children.filter((c): c is Element => c.type === 'element');
	const displayIndex = topElements.findIndex(
		(el) => el.tagName === 'article-ad-slot' && el.properties?.slot === ADSENSE_SLOTS.display,
	);
	assert.ok(
		displayIndex >= 2,
		`display slot should appear after opening h2 + p (got ${displayIndex})`,
	);
	assert.equal(topElements[0].tagName, 'h2');
	assert.equal(topElements[1].tagName, 'p');
});

test('real corpus sample (short, medium, long EN & KO posts) obeys <= 25% mobile density', async () => {
	const repoRoot = fileURLToPath(new URL('../../..', import.meta.url));
	const samples = [
		'src/content/posts/en/backend/class-validator-ishexcolor-alpha-forms.md',
		'src/content/posts/ko/backend/class-validator-ishexcolor-alpha-forms.md',
		'src/content/posts/en/devops/state-invariant-flag-drift-recovery.md',
		'src/content/posts/ko/devops/state-invariant-flag-drift-recovery.md',
		'src/content/posts/en/security/traefik-keycloak-forwardauth.md',
		'src/content/posts/ko/security/traefik-keycloak-forwardauth.md',
		'src/content/posts/en/ai-ml/ai-code-review-confusion-patterns.md',
		'src/content/posts/ko/ai-ml/ai-code-review-confusion-patterns.md',
	];

	for (const relPath of samples) {
		const raw = readFileSync(join(repoRoot, relPath), 'utf8');
		const { content } = matter(raw);
		const hast = await markdownToHast(content);
		const plan = planArticleAds(hast);
		assert.ok(
			plan.estimatedMobileDensity <= MAX_MOBILE_AD_DENSITY,
			`${relPath}: density ${(plan.estimatedMobileDensity * 100).toFixed(1)}% exceeded 25%`,
		);
	}
});
