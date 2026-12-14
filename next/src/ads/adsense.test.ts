/**
 * Unit tests for Google AdSense publisher-ID derivation, strict article-only
 * route eligibility, EN/KO ad-density scaling (<= 25% mobile safety margin),
 * and AST block protection (code blocks, Mermaid diagrams, tables, blockquotes,
 * lists, headings, and colon lead-ins).
 *
 * Run: pnpm exec tsx --test next/src/ads/adsense.test.ts. `pnpm test:scripts`
 * runs this suite in CI and `.husky/pre-push`.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import matter from 'gray-matter';
import type { Element, Root as HastRoot } from 'hast';
import remarkGfm from 'remark-gfm';
import remarkParse from 'remark-parse';
import remarkRehype from 'remark-rehype';
import { unified } from 'unified';
import { SKIP, visit } from 'unist-util-visit';

import { shouldUseFullNavigation } from '../content/article-contract';
import { remarkMermaidNode } from '../markdown/plugins/remark-mermaid-node';
import {
	ADSENSE_SLOTS,
	adSenseScriptUrl,
	isAdEligibleRoute,
	parseAdSenseClientId,
	readAdSenseClientId,
} from './adsense-config';
import {
	MAX_IN_ARTICLE_SLOTS,
	MAX_MOBILE_AD_DENSITY,
	injectArticleAds,
	planArticleAds,
} from './article-ad-plan';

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

// --- 2. Strict article-only route eligibility ---

test('isAdEligibleRoute allows ONLY /posts/[slug] and /ko/posts/[slug]', () => {
	for (const allowed of [
		'/posts/redis-caching-patterns',
		'/ko/posts/redis-caching-patterns',
		'/posts/ai-code-review-confusion-patterns?utm=test#section',
		'/ko/posts/uv-lock-best-practice#top',
	]) {
		assert.equal(isAdEligibleRoute(allowed), true, `expected eligible: ${allowed}`);
	}

	for (const blocked of [
		'/',
		'/ko',
		'/posts',
		'/ko/posts',
		'/posts/',
		'/ko/posts/',
		'/posts/redis-caching-patterns.md',
		'/ko/posts/redis-caching-patterns.md',
		'/posts/a/b',
		'/ko/posts/a/b',
		'/wire',
		'/ko/wire',
		'/wire/archive',
		'/ko/wire/archive',
		'/wire/models',
		'/ko/wire/models',
		'/about',
		'/ko/about',
		'/privacy',
		'/ko/privacy',
		'/study',
		'/ko/study',
		'/study/dsa-i',
		'/system',
		'/ko/system',
		'/system/b3',
		'/feed',
		'/ko/feed',
		'/talks',
		'/ko/talks',
		'/talks/my-career',
		'/404',
		'/not-found',
	]) {
		assert.equal(isAdEligibleRoute(blocked), false, `expected ineligible: ${blocked}`);
	}
});

test('shouldUseFullNavigation forces document reload only when leaving an article for a non-article route', () => {
	assert.equal(shouldUseFullNavigation('/posts/redis-caching-patterns', '/'), true);
	assert.equal(shouldUseFullNavigation('/posts/redis-caching-patterns', '/privacy'), true);
	assert.equal(shouldUseFullNavigation('/posts/redis-caching-patterns', '/wire'), true);
	assert.equal(shouldUseFullNavigation('/ko/posts/redis-caching-patterns', '/ko/privacy'), true);
	assert.equal(shouldUseFullNavigation('/ko/posts/redis-caching-patterns', '/ko?tag=ai'), true);

	assert.equal(
		shouldUseFullNavigation('/posts/redis-caching-patterns', '/posts/uv-lock-best-practice'),
		false,
	);
	assert.equal(
		shouldUseFullNavigation('/ko/posts/redis-caching-patterns', '/ko/posts/uv-lock-best-practice'),
		false,
	);
	assert.equal(shouldUseFullNavigation('/', '/posts/redis-caching-patterns'), false);
	assert.equal(shouldUseFullNavigation('/', '/privacy'), false);
	assert.equal(shouldUseFullNavigation('/wire', '/about'), false);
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
