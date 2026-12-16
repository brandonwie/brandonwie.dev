import type { Element, ElementContent, Root as HastRoot } from 'hast';

import budget from './ad-budget.json';
import { ADSENSE_SLOTS } from './adsense-config';

/**
 * Conservative mobile (375px viewport) vertical height budgets per manual ad unit,
 * including the subtle container padding and localized "Advertisement" label.
 *
 * The values live in `ad-budget.json` because `scripts/check-layout.mjs` fills
 * every slot of a built page with a unit of exactly this height.
 */
export const AD_MOBILE_HEIGHT_PX = {
	display: budget.mobileUnitHeightPx.display,
	inArticle: budget.mobileUnitHeightPx['in-article'],
	multiplex: budget.mobileUnitHeightPx.multiplex,
} as const;

/**
 * Safety ceiling below the Coalition for Better Ads 30% mobile ad-density limit,
 * leaving headroom for anchor overlays. Density is ad height divided by the
 * height of the content plus the ads (`maxAdHeightForMobileContent`).
 */
export const MAX_MOBILE_AD_DENSITY = budget.maxMobileDensity;

/** Minimum equivalent-word thresholds for each manual slot type. */
export const DISPLAY_MIN_WORDS = 550;
export const IN_ARTICLE_MIN_WORDS = 600;
export const MULTIPLEX_MIN_WORDS = 350;
export const MAX_IN_ARTICLE_SLOTS = 5;

/**
 * Hangul syllables per English word equivalent.
 *
 * Matches the site's reading-time ratio (200 EN words/min vs 500 Hangul/min)
 * and aligns ~650-800 EN words with ~1,800-2,400 Korean characters (including
 * spaces and mixed technical terms).
 */
export const HANGUL_PER_WORD = 2.6;

/** Estimated mobile height of the article header (crumbs, H1, lede, metadata). */
const ARTICLE_HEADER_MOBILE_HEIGHT_PX = 340;
/** Minimum spacing between consecutive in-flow ads (in estimated mobile pixels and eq words). */
const MIN_AD_GAP_HEIGHT_PX = 1050;
const MIN_AD_GAP_WORDS = 280;
/** Minimum editorial tail kept between the last inline ad and the end of the article body. */
const MIN_TAIL_HEIGHT_PX = 700;
const MIN_TAIL_WORDS = 150;
/** Maximum intro span before placing Slot A ("below intro"). */
const MAX_INTRO_WORDS = 360;

const HANGUL_RE = /[가-힣]/g;
const HEADING_RE = /^h[1-6]$/;
const PROTECTED_TAGS = new Set([
	'figure',
	'pre',
	'table',
	'blockquote',
	'ul',
	'ol',
	'mermaid-diagram',
]);

export type InlineAdVariant = 'display' | 'in-article';

export interface PlannedInlineAd {
	/** Index into `tree.children` where the ad element is inserted before `tree.children[index]`. */
	index: number;
	variant: InlineAdVariant;
	slot: string;
}

export interface ArticleAdPlan {
	equivalentWords: number;
	estimatedMobileHeightPx: number;
	estimatedAdHeightPx: number;
	estimatedMobileDensity: number;
	inlineAds: PlannedInlineAd[];
	includeDisplay: boolean;
	inArticleCount: number;
	includeMultiplex: boolean;
}

interface TopLevelBlock {
	childIndex: number;
	node: Element;
	tagName: string;
	eqWords: number;
	heightPx: number;
	cumWordsAfter: number;
	cumHeightAfter: number;
	endsWithColon: boolean;
}

interface BoundaryCandidate {
	/** Position in `blocks` array (inserts immediately before `blocks[blockPos]`). */
	blockPos: number;
	/** Position in `tree.children` (inserts immediately before `tree.children[childIndex]`). */
	childIndex: number;
	/** Lower is better: 1 = before h2, 2 = between paragraphs, 3 = before h3 or after block -> p. */
	tier: 1 | 2 | 3;
	cumWordsBefore: number;
	cumHeightBefore: number;
}

function hasClass(node: Element, className: string): boolean {
	const value: unknown = node.properties?.className;
	if (Array.isArray(value)) return value.includes(className);
	if (typeof value === 'string') return value.split(/\s+/).includes(className);
	return false;
}

function isCodeBlock(node: Element): boolean {
	return node.tagName === 'pre' || (node.tagName === 'figure' && hasClass(node, 'code'));
}

/** Extract visible text from a HAST subtree, omitting diagram source and code-frame headers. */
function extractText(node: ElementContent, skipCodeFrames = false): string {
	if (node.type === 'text') return node.value;
	if (node.type !== 'element') return '';
	if (node.tagName === 'mermaid-diagram') return '';
	if (skipCodeFrames && isCodeBlock(node)) return '';
	if (node.tagName === 'figcaption') return '';
	let out = '';
	for (const child of node.children) {
		out += extractText(child, skipCodeFrames);
	}
	return out;
}

/** Count equivalent words from prose text (EN words + weighted Hangul syllables). */
export function countEquivalentWords(text: string): number {
	const hangul = text.match(HANGUL_RE)?.length ?? 0;
	const nonHangulWords = text.replace(HANGUL_RE, ' ').split(/\s+/).filter(Boolean).length;
	return nonHangulWords + hangul / HANGUL_PER_WORD;
}

/** Approximate visual character width in Latin-char equivalents (Hangul glyphs are ~2x wide). */
function visualLength(text: string): number {
	const trimmed = text.trim();
	if (!trimmed) return 0;
	const hangul = trimmed.match(HANGUL_RE)?.length ?? 0;
	return trimmed.length + hangul;
}

function countElements(node: Element, tagName: string): number {
	let count = node.tagName === tagName ? 1 : 0;
	for (const child of node.children) {
		if (child.type === 'element') count += countElements(child, tagName);
	}
	return count;
}

function estimateListHeightPx(node: Element): number {
	let total = 20;
	for (const child of node.children) {
		if (child.type === 'element' && child.tagName === 'li') {
			const chars = visualLength(extractText(child));
			total += Math.max(1, Math.ceil(chars / 38)) * 30 + 8;
		}
	}
	return total;
}

function estimateBlockHeightPx(node: Element): number {
	if (node.tagName === 'mermaid-diagram') return 260;
	if (isCodeBlock(node)) {
		const rawCode = extractText(node, false);
		const lines = Math.max(2, rawCode.split(/\r?\n/).length);
		return lines * 23 + 68;
	}
	if (node.tagName === 'table') {
		const rows = Math.max(2, countElements(node, 'tr'));
		return rows * 40 + 24;
	}
	if (node.tagName === 'ul' || node.tagName === 'ol') {
		return estimateListHeightPx(node);
	}
	if (node.tagName === 'blockquote') {
		const chars = visualLength(extractText(node));
		return Math.max(1, Math.ceil(chars / 38)) * 30 + 24;
	}
	if (node.tagName === 'hr') return 48;

	const chars = visualLength(extractText(node));
	if (node.tagName === 'h2') return Math.max(1, Math.ceil(chars / 24)) * 32 + 56;
	if (node.tagName === 'h3') return Math.max(1, Math.ceil(chars / 28)) * 28 + 44;
	if (HEADING_RE.test(node.tagName)) return Math.max(1, Math.ceil(chars / 32)) * 25 + 36;
	if (node.tagName === 'p') return Math.max(1, Math.ceil(chars / 42)) * 30 + 21;

	return Math.max(32, Math.ceil(chars / 42) * 30 + 16);
}

/**
 * Desired mid-article in-article slot count from equivalent word count before
 * applying the 25% mobile vertical ad-density ceiling and boundary availability.
 */
export function targetInArticleCount(equivalentWords: number): number {
	if (equivalentWords < IN_ARTICLE_MIN_WORDS) return 0;
	if (equivalentWords < 1300) return 1;
	if (equivalentWords < 2100) return 2;
	if (equivalentWords < 2850) return 3;
	if (equivalentWords < 3600) return 4;
	return MAX_IN_ARTICLE_SLOTS;
}

/**
 * Maximum total manual ad height that preserves `adHeight / (contentHeight + adHeight) <= MAX_MOBILE_AD_DENSITY`.
 */
export function maxAdHeightForMobileContent(contentHeightPx: number): number {
	return (contentHeightPx * MAX_MOBILE_AD_DENSITY) / (1 - MAX_MOBILE_AD_DENSITY);
}

function collectTopLevelBlocks(tree: HastRoot): TopLevelBlock[] {
	const blocks: TopLevelBlock[] = [];
	let cumWords = 0;
	let cumHeight = ARTICLE_HEADER_MOBILE_HEIGHT_PX;

	for (let i = 0; i < tree.children.length; i++) {
		const child = tree.children[i];
		if (child.type !== 'element') continue;
		const proseText = extractText(child, true);
		const eqWords = countEquivalentWords(proseText);
		const heightPx = estimateBlockHeightPx(child);
		cumWords += eqWords;
		cumHeight += heightPx;
		blocks.push({
			childIndex: i,
			node: child,
			tagName: child.tagName,
			eqWords,
			heightPx,
			cumWordsAfter: cumWords,
			cumHeightAfter: cumHeight,
			endsWithColon: child.tagName === 'p' && /[:：]\s*$/.test(proseText.trim()),
		});
	}

	return blocks;
}

function collectSafeBoundaries(blocks: TopLevelBlock[]): BoundaryCandidate[] {
	const candidates: BoundaryCandidate[] = [];

	for (let pos = 1; pos < blocks.length; pos++) {
		const prev = blocks[pos - 1];
		const next = blocks[pos];

		// Never separate a heading from the content immediately beneath it.
		if (HEADING_RE.test(prev.tagName)) continue;

		// Never split a lead-in paragraph ending with ":" from its code/list/table/diagram.
		if (prev.endsWithColon && PROTECTED_TAGS.has(next.tagName)) continue;

		let tier: 1 | 2 | 3 | null = null;
		if (next.tagName === 'h2') {
			tier = 1;
		} else if (prev.tagName === 'p' && next.tagName === 'p') {
			tier = 2;
		} else if (
			next.tagName === 'h3' ||
			(PROTECTED_TAGS.has(prev.tagName) && next.tagName === 'p')
		) {
			tier = 3;
		}

		if (tier !== null) {
			candidates.push({
				blockPos: pos,
				childIndex: next.childIndex,
				tier,
				cumWordsBefore: prev.cumWordsAfter,
				cumHeightBefore: prev.cumHeightAfter,
			});
		}
	}

	return candidates;
}

function hasParagraphBefore(blocks: TopLevelBlock[], blockPos: number): boolean {
	for (let i = 0; i < blockPos; i++) {
		if (blocks[i].tagName === 'p') return true;
	}
	return false;
}

function pickDisplayBoundary(
	blocks: TopLevelBlock[],
	candidates: BoundaryCandidate[],
	totalWords: number,
	totalHeight: number,
): BoundaryCandidate | null {
	const eligible = candidates.filter(
		(candidate) =>
			hasParagraphBefore(blocks, candidate.blockPos) &&
			totalHeight - candidate.cumHeightBefore >= MIN_TAIL_HEIGHT_PX &&
			totalWords - candidate.cumWordsBefore >= MIN_TAIL_WORDS,
	);
	if (eligible.length === 0) return null;

	// Prefer the boundary right before the first <h2> after the intro paragraphs,
	// provided the intro isn't unusually long.
	const introH2 = eligible.find(
		(candidate) => candidate.tier === 1 && candidate.cumWordsBefore <= MAX_INTRO_WORDS,
	);
	if (introH2) return introH2;

	// Otherwise pick the earliest safe prose/section boundary after at least 1 paragraph
	// (within the opening ~35% of the article).
	const early = eligible.find(
		(candidate) => candidate.cumWordsBefore <= Math.max(MAX_INTRO_WORDS, totalWords * 0.35),
	);
	return early ?? null;
}

function pickInArticleBoundaries(
	candidates: BoundaryCandidate[],
	desiredCount: number,
	displayBoundary: BoundaryCandidate | null,
	totalWords: number,
	totalHeight: number,
): BoundaryCandidate[] {
	if (desiredCount <= 0) return [];

	const startPos = displayBoundary ? displayBoundary.blockPos : 0;
	const startHeight = displayBoundary
		? displayBoundary.cumHeightBefore
		: ARTICLE_HEADER_MOBILE_HEIGHT_PX +
			Math.min(900, (totalHeight - ARTICLE_HEADER_MOBILE_HEIGHT_PX) * 0.2);
	const startWords = displayBoundary ? displayBoundary.cumWordsBefore : 0;

	const maxHeight = totalHeight - MIN_TAIL_HEIGHT_PX;
	const maxWords = totalWords - MIN_TAIL_WORDS;
	if (maxHeight <= startHeight || maxWords <= startWords) return [];

	const pool = candidates.filter(
		(candidate) =>
			candidate.blockPos > startPos &&
			candidate.cumHeightBefore <= maxHeight &&
			candidate.cumWordsBefore <= maxWords,
	);
	if (pool.length === 0) return [];

	const chosen: BoundaryCandidate[] = [];
	const span = maxHeight - startHeight;

	for (let slotIndex = 1; slotIndex <= desiredCount; slotIndex++) {
		const targetHeight = startHeight + (span * slotIndex) / (desiredCount + 1);
		const prevHeight =
			chosen.length > 0
				? chosen[chosen.length - 1].cumHeightBefore
				: displayBoundary
					? displayBoundary.cumHeightBefore
					: ARTICLE_HEADER_MOBILE_HEIGHT_PX;
		const prevWords =
			chosen.length > 0
				? chosen[chosen.length - 1].cumWordsBefore
				: displayBoundary
					? displayBoundary.cumWordsBefore
					: 0;
		const prevBlockPos = chosen.length > 0 ? chosen[chosen.length - 1].blockPos : startPos;

		// Score candidates that keep safe distance from previous ads and prefer h2 > p-p > fallback.
		let best: BoundaryCandidate | null = null;
		let bestScore = Number.POSITIVE_INFINITY;

		for (const candidate of pool) {
			if (candidate.blockPos <= prevBlockPos) continue;
			const heightGap = candidate.cumHeightBefore - prevHeight;
			const wordGap = candidate.cumWordsBefore - prevWords;
			if (heightGap < MIN_AD_GAP_HEIGHT_PX && wordGap < MIN_AD_GAP_WORDS) continue;

			const distance = Math.abs(candidate.cumHeightBefore - targetHeight);
			const tierPenalty = (candidate.tier - 1) * 260;
			const score = distance + tierPenalty;
			if (score < bestScore) {
				bestScore = score;
				best = candidate;
			}
		}

		if (best) chosen.push(best);
	}

	return chosen;
}

/**
 * Plan deterministic, regulation-safe ad placements for a post's HAST tree.
 *
 * Guarantees:
 * - Never inserts inside code blocks, Mermaid diagrams, tables, blockquotes, or lists
 *   (only splices at top-level `tree.children` boundaries).
 * - Never places Slot A above the H1, metadata, or introductory paragraph(s).
 * - Enforces `estimatedMobileDensity <= MAX_MOBILE_AD_DENSITY` (25% margin under
 *   the Coalition for Better Ads 30% mobile standard).
 */
export function planArticleAds(tree: HastRoot): ArticleAdPlan {
	const blocks = collectTopLevelBlocks(tree);
	const lastBlock = blocks[blocks.length - 1];
	const equivalentWords = Math.round(lastBlock?.cumWordsAfter ?? 0);
	const estimatedMobileHeightPx = Math.round(
		lastBlock?.cumHeightAfter ?? ARTICLE_HEADER_MOBILE_HEIGHT_PX,
	);
	const maxAdHeightPx = maxAdHeightForMobileContent(estimatedMobileHeightPx);
	const candidates = collectSafeBoundaries(blocks);

	let usedAdHeight = 0;

	// Slot A: below-intro Display (3945481726)
	let displayBoundary: BoundaryCandidate | null = null;
	if (
		equivalentWords >= DISPLAY_MIN_WORDS &&
		usedAdHeight + AD_MOBILE_HEIGHT_PX.display <= maxAdHeightPx
	) {
		displayBoundary = pickDisplayBoundary(
			blocks,
			candidates,
			equivalentWords,
			estimatedMobileHeightPx,
		);
		if (displayBoundary) {
			usedAdHeight += AD_MOBILE_HEIGHT_PX.display;
		}
	}

	// Slot C: end-of-article Multiplex (4627862218) on substantial articles
	let includeMultiplex = false;
	if (
		equivalentWords >= MULTIPLEX_MIN_WORDS &&
		usedAdHeight + AD_MOBILE_HEIGHT_PX.multiplex <= maxAdHeightPx
	) {
		includeMultiplex = true;
		usedAdHeight += AD_MOBILE_HEIGHT_PX.multiplex;
	}

	// Slot B: dynamic length-scaled In-article units (3698244721)
	const desiredInArticle = targetInArticleCount(equivalentWords);
	const remainingBudget = Math.max(0, maxAdHeightPx - usedAdHeight);
	const maxInArticleByDensity = Math.floor(remainingBudget / AD_MOBILE_HEIGHT_PX.inArticle);
	const allowedInArticle = Math.min(desiredInArticle, maxInArticleByDensity, MAX_IN_ARTICLE_SLOTS);

	const inArticleBoundaries = pickInArticleBoundaries(
		candidates,
		allowedInArticle,
		displayBoundary,
		equivalentWords,
		estimatedMobileHeightPx,
	);
	usedAdHeight += inArticleBoundaries.length * AD_MOBILE_HEIGHT_PX.inArticle;

	const inlineAds: PlannedInlineAd[] = [];
	if (displayBoundary) {
		inlineAds.push({
			index: displayBoundary.childIndex,
			variant: 'display',
			slot: ADSENSE_SLOTS.display,
		});
	}
	for (const boundary of inArticleBoundaries) {
		inlineAds.push({
			index: boundary.childIndex,
			variant: 'in-article',
			slot: ADSENSE_SLOTS.inArticle,
		});
	}
	inlineAds.sort((a, b) => a.index - b.index);

	const estimatedMobileDensity =
		usedAdHeight === 0 ? 0 : usedAdHeight / (estimatedMobileHeightPx + usedAdHeight);

	return {
		equivalentWords,
		estimatedMobileHeightPx,
		estimatedAdHeightPx: usedAdHeight,
		estimatedMobileDensity,
		inlineAds,
		includeDisplay: displayBoundary !== null,
		inArticleCount: inArticleBoundaries.length,
		includeMultiplex,
	};
}

/**
 * Plan and splice `<article-ad-slot>` HAST elements into top-level `tree.children`.
 *
 * Splices in descending index order so planned indices stay exact without shifting.
 */
export function injectArticleAds(
	tree: HastRoot,
	{
		slug,
		clientId,
		label,
	}: {
		slug: string;
		clientId: string;
		label: string;
	},
): ArticleAdPlan {
	const plan = planArticleAds(tree);
	let inArticleOrdinal = plan.inArticleCount;

	for (let i = plan.inlineAds.length - 1; i >= 0; i--) {
		const placement = plan.inlineAds[i];
		const slotKey =
			placement.variant === 'display'
				? `${slug}-display`
				: `${slug}-in-article-${inArticleOrdinal--}`;
		const adElement: Element = {
			type: 'element',
			tagName: 'article-ad-slot',
			properties: {
				variant: placement.variant,
				client: clientId,
				slot: placement.slot,
				slotkey: slotKey,
				label,
			},
			children: [],
		};
		tree.children.splice(placement.index, 0, adElement);
	}

	return plan;
}
