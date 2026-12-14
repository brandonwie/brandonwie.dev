import { unified } from 'unified';
import remarkParse from 'remark-parse';
import remarkGfm from 'remark-gfm';
import remarkRehype from 'remark-rehype';
import rehypeSlug from 'rehype-slug';
import rehypeShiki, { type RehypeShikiOptions } from '@shikijs/rehype';
import { toJsxRuntime } from 'hast-util-to-jsx-runtime';
import { Fragment } from 'react';
import { jsx, jsxs } from 'react/jsx-runtime';
import matter from 'gray-matter';
import type { Element, Root as HastRoot } from 'hast';
import type { ComponentType, ReactElement } from 'react';
import { EXIT, SKIP, visit } from 'unist-util-visit';
import { VFile } from 'vfile';
import type { BundledLanguage } from 'shiki';

import { injectArticleAds, type ArticleAdPlan } from '../ads/article-ad-plan';
import { remarkMermaidNode } from './plugins/remark-mermaid-node';
import { educateSource } from './plugins/remark-smart-typography';
import { remarkTocExtract } from '../../../src/lib/plugins/remark-toc-extract.js';
import Mermaid from '../components/Mermaid';

export interface Heading {
	text: string;
	depth: number;
	id: string;
}

export interface ArticleAdSlotElementProps {
	variant: 'display' | 'in-article' | 'multiplex';
	client: string;
	slot: string;
	slotkey: string;
	label: string;
}

export interface ArticleAdInjectionOptions {
	slug: string;
	clientId: string;
	label: string;
	component: ComponentType<ArticleAdSlotElementProps>;
}

export interface RenderedMarkdown {
	/** React elements, not an HTML string: Mermaid has to be a real component. */
	content: ReactElement;
	/** Frontmatter, parsed separately and merged with what the plugins compute. */
	frontmatter: Record<string, unknown>;
	headings: Heading[];
	adPlan?: ArticleAdPlan;
}

export type ParsedMarkdownSource = Pick<matter.GrayMatterFile<string>, 'data' | 'content'>;

/** Languages the build highlights. A fence in any other language renders as plain text. */
export const SHIKI_LANGS: BundledLanguage[] = [
	'javascript',
	'typescript',
	'python',
	'bash',
	'json',
	'yaml',
	'markdown',
	'sql',
	'go',
	'rust',
	'css',
	'html',
	'svelte',
	'jsx',
	'tsx',
	'dockerfile',
	'hcl',
	'terraform',
	'toml',
	'ini',
];

/**
 * One theme per colour scheme. With `defaultColor: false` Shiki writes both
 * colours on every token as `--shiki-light` and `--shiki-dark`, and
 * `src/app.css` picks one with `light-dark()`.
 */
// The `-default` GitHub themes: every token colour is at least 4.5:1 on the
// code background of its theme (the older `github-light` and `github-dark`
// drew comments and parameters under that).
export const SHIKI_THEMES = { light: 'github-light-default', dark: 'github-dark-default' } as const;

/**
 * Stamps the fence language onto each highlighted `<pre>` as `data-language`,
 * which `rehypeReadingBlocks` reads for the bar above the block.
 *
 * `this.options.lang` is the language Shiki actually highlighted with: the
 * fence id as written (`ts`, `typescript`, `bash`, ...) or, for a fence whose
 * language is not in SHIKI_LANGS, the `text` fallback. A fence with NO
 * language is never highlighted (no `defaultLanguage`), so it has no language
 * to show.
 */
// Typed through the plugin's own options: `shiki` and `@shikijs/rehype` resolve
// different `@shikijs/types` patch versions, whose transformer types disagree.
const preLanguageAttribute: NonNullable<RehypeShikiOptions['transformers']>[number] = {
	name: 'pre-data-language',
	pre(node) {
		node.properties['data-language'] = this.options.lang;
	},
};

/** Each h2 to h4 links to itself, so a reader can copy the address of a section. */
function rehypeHeadingLinks() {
	return (tree: HastRoot) => {
		visit(tree, 'element', (node) => {
			if (!/^h[234]$/.test(node.tagName) || typeof node.properties.id !== 'string') return;
			// A link inside a link is invalid HTML: a heading that already has one stays as it is.
			let hasLink = false;
			visit(node, 'element', (inner) => {
				if (inner.tagName !== 'a') return;
				hasLink = true;
				return EXIT;
			});
			if (hasLink) return;
			node.children = [
				{
					type: 'element',
					tagName: 'a',
					properties: { href: `#${node.properties.id}` },
					children: node.children,
				},
			];
		});
	};
}

/**
 * Wraps each code block in a figure with a bar above it: the language and a
 * copy button. The button is server-rendered; `CodeCopy` gives it its action.
 */
function rehypeReadingBlocks({ copyLabel }: { copyLabel: string }) {
	return (tree: HastRoot) => {
		visit(tree, 'element', (node, index, parent) => {
			// GFM outputs disabled checkboxes as siblings of the visible label.
			// Wrap only the inline part so a nested list keeps its own labels.
			if (
				(node.tagName === 'li' || node.tagName === 'p') &&
				node.children[0]?.type === 'element' &&
				node.children[0].tagName === 'input' &&
				node.children[0].properties.type === 'checkbox'
			) {
				const boundary = node.children.findIndex(
					(child) =>
						child.type === 'element' &&
						['ol', 'ul', 'p', 'pre', 'blockquote', 'table'].includes(child.tagName),
				);
				const label: Element = {
					type: 'element',
					tagName: 'label',
					properties: {},
					children: node.children.splice(0, boundary === -1 ? node.children.length : boundary),
				};
				node.children.unshift(label);
			}
			// Long tables and plain code blocks both scroll within their own box.
			if (node.tagName === 'table' || node.tagName === 'pre') node.properties.tabIndex = 0;
			if (node.tagName !== 'pre' || !parent || index === undefined) return;
			const language = node.properties['data-language'];
			const frame: Element = {
				type: 'element',
				tagName: 'figure',
				properties: { className: ['code'] },
				children: [
					{
						type: 'element',
						tagName: 'figcaption',
						properties: {},
						children: [
							{
								type: 'element',
								tagName: 'span',
								properties: {},
								children: [{ type: 'text', value: typeof language === 'string' ? language : '' }],
							},
							{
								type: 'element',
								tagName: 'button',
								properties: { type: 'button', className: ['code__copy'] },
								children: [{ type: 'text', value: copyLabel }],
							},
						],
					},
					node,
				],
			};
			parent.children[index] = frame;
			// The `pre` is now inside the frame: do not visit it again.
			return SKIP;
		});
	};
}

/**
 * Markdown to React elements.
 *
 * Order matters twice over:
 *
 *  1. Frontmatter is parsed BEFORE the tree is built, and seeded into
 *     `vFile.data.fm`, because `remark-toc-extract` reads and extends that
 *     object.
 *  2. `remarkMermaidNode` runs at the REMARK stage, so the highlighter never
 *     sees a mermaid fence.
 *
 * The result is HAST converted to React elements. Serializing to an HTML string
 * and using `dangerouslySetInnerHTML` would be simpler and would make the
 * mermaid client component impossible to hydrate.
 */
export async function renderMarkdown(
	source: string | ParsedMarkdownSource,
	{
		copyLabel = 'Copy',
		articleAds,
	}: { copyLabel?: string; articleAds?: ArticleAdInjectionOptions } = {},
): Promise<RenderedMarkdown> {
	const { data: frontmatter, content: raw } = typeof source === 'string' ? matter(source) : source;
	// Typography is applied to the SOURCE, before this pipeline parses it, with
	// text nodes found by this pipeline's own parser configuration -- see
	// `plugins/remark-smart-typography.ts`. Everything downstream, the heading
	// list included, therefore sees the typeset text.
	const content = educateSource(raw);

	const processor = unified()
		.use(remarkParse)
		.use(remarkMermaidNode)
		// `singleTilde` defaults to true and turns a lone `~` between two inline
		// code spans into <del>, so Korean prose like `T00`~`T24` rendered
		// struck-through. GFM only needs the standard `~~` form for real
		// strikethrough.
		.use(remarkGfm, { singleTilde: false })
		.use(remarkTocExtract)
		.use(remarkRehype, {
			// Raw HTML stays fail-closed: raw HTML nodes in posts are dropped, never
			// rendered.
			allowDangerousHtml: false,
		})
		.use(rehypeSlug)
		.use(rehypeShiki, {
			themes: SHIKI_THEMES,
			defaultColor: false,
			langs: SHIKI_LANGS,
			fallbackLanguage: 'text',
			transformers: [preLanguageAttribute],
		} satisfies RehypeShikiOptions)
		.use(rehypeHeadingLinks)
		.use(rehypeReadingBlocks, { copyLabel });

	// Frontmatter is seeded onto the vfile BEFORE the transformers run, because
	// remark-toc-extract reads `data.fm` and extends it.
	const vfile = new VFile({ value: content });
	vfile.data.fm = { ...frontmatter };

	const hast = await processor.run(processor.parse(vfile), vfile);
	const data = (vfile.data.fm ?? {}) as Record<string, unknown>;

	const adPlan = articleAds
		? injectArticleAds(hast, {
				slug: articleAds.slug,
				clientId: articleAds.clientId,
				label: articleAds.label,
			})
		: undefined;

	const element = toJsxRuntime(hast, {
		Fragment,
		jsx,
		jsxs,
		components: articleAds
			? { 'mermaid-diagram': Mermaid, 'article-ad-slot': articleAds.component }
			: { 'mermaid-diagram': Mermaid },
		passKeys: true,
		passNode: false,
	});

	return {
		content: element,
		frontmatter: data,
		headings: (data.headings as Heading[]) ?? [],
		adPlan,
	};
}
