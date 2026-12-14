import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

import matter from 'gray-matter';
import { cache } from 'react';

import type { ArticleAdPlan } from '../ads/article-ad-plan';
import { articleCopy } from '../i18n/copy';
import type { Locale } from '../i18n/locale';
import {
	renderMarkdown,
	type ArticleAdInjectionOptions,
	type Heading,
	type ParsedMarkdownSource,
} from '../markdown/pipeline';
import { readingMinutes } from '../markdown/reading-time';

/**
 * Post loading for the Next candidate.
 *
 * The SvelteKit original is `src/routes/posts/[slug]/+page.ts`, which uses
 * `import.meta.glob` to turn every markdown file into a lazily-imported module.
 * That is a Vite feature with no Next equivalent, and it is one of the 17
 * `import.meta.glob` call sites contract C5 is about. Under `output: 'export'`
 * the files are read from disk at build time instead, which is the same work
 * without the bundler in the middle.
 *
 * Frontmatter is parsed by gray-matter, exactly as the markdown pipeline
 * already does, so a date written unquoted in YAML stays a `Date` and a quoted
 * one stays a string. That distinction is load-bearing: the baseline's JSON-LD
 * carries `datePublished` as an ISO timestamp and `dateModified` as a bare
 * `YYYY-MM-DD`, because the source file quotes one and not the other.
 */

/**
 * Content lives one level above this package, in the repository the SvelteKit
 * app still owns.
 *
 * The root is derived from the working directory rather than `import.meta.url`.
 * The first version used `new URL('../../../', import.meta.url)`, which reads
 * naturally and does not build: Turbopack treats the URL argument as a module
 * specifier and fails with `Can't resolve '../../../'`. `next build` runs with
 * the working directory set to this package, the same assumption Tailwind's
 * source detection already relies on, so `../` is the repository root.
 */
const CONTENT_ROOT = join(process.cwd(), '..', 'src/content/posts');

interface ParsedPost extends ParsedMarkdownSource {
	/** Minutes to read the body. The index and the post page both read it from here. */
	readingTime: number;
}

interface PostSourceCacheEntry {
	mtimeMs: number;
	size: number;
	parsed: ParsedPost;
}

interface DirectoryStamp {
	path: string;
	mtimeMs: number;
	ctimeMs: number;
}

interface PostFileListCacheEntry {
	files: string[];
	directories: DirectoryStamp[];
}

const postSourceCache = new Map<string, PostSourceCacheEntry>();
const postFileListCache = new Map<string, PostFileListCacheEntry>();

export type { Locale };

export interface PostFrontmatter {
	title: string;
	description: string;
	date: string | Date;
	updated?: string | Date;
	tags: string[];
	category: string;
	draft?: boolean;
}

export interface LoadedPost {
	slug: string;
	locale: Locale;
	frontmatter: PostFrontmatter;
	content: Awaited<ReturnType<typeof renderMarkdown>>['content'];
	readingTime: number;
	headings: Heading[];
	hasKoreanTranslation: boolean;
	adPlan?: ArticleAdPlan;
}

function walk(dir: string, out: string[], directories: DirectoryStamp[]): string[] {
	const directory = statSync(dir);
	directories.push({ path: dir, mtimeMs: directory.mtimeMs, ctimeMs: directory.ctimeMs });
	for (const entry of readdirSync(dir, { withFileTypes: true })) {
		const full = join(dir, entry.name);
		if (entry.isDirectory()) walk(full, out, directories);
		else if (entry.isSymbolicLink() && statSync(full).isDirectory()) walk(full, out, directories);
		else if (entry.name.endsWith('.md')) out.push(full);
	}
	return out;
}

function directoryListIsFresh(directories: DirectoryStamp[]): boolean {
	return directories.every((cached) => {
		try {
			const current = statSync(cached.path);
			return (
				current.isDirectory() &&
				current.mtimeMs === cached.mtimeMs &&
				current.ctimeMs === cached.ctimeMs
			);
		} catch {
			return false;
		}
	});
}

/** Process-local directory cache, revalidated across every previously discovered directory. */
function listPostFiles(locale: Locale): string[] {
	const root = join(CONTENT_ROOT, locale);
	const cached = postFileListCache.get(root);
	if (cached && directoryListIsFresh(cached.directories)) return cached.files;

	const directories: DirectoryStamp[] = [];
	const files = walk(root, [], directories);
	postFileListCache.set(root, { files, directories });
	return files;
}

/** Process-local build cache, revalidated with a file-metadata freshness heuristic. */
function readParsedPost(file: string): ParsedPost {
	const { mtimeMs, size } = statSync(file);
	const cached = postSourceCache.get(file);
	if (cached?.mtimeMs === mtimeMs && cached.size === size) return cached.parsed;

	const m = matter(readFileSync(file, 'utf8'));
	const parsed: ParsedPost = {
		data: m.data,
		content: m.content,
		readingTime: readingMinutes(m.content),
	};
	postSourceCache.set(file, { mtimeMs, size, parsed });
	return parsed;
}

/**
 * The slug of a post file: its basename with `.md` removed.
 *
 * WHY IT THROWS. Every SvelteKit call site derives the slug the same way --
 * `path.split('/').pop()?.replace('.md', '') ?? ''` -- and the `?? ''` makes an
 * underivable path a SILENT empty slug. An empty slug does not stop anything:
 * `sitemap.xml` would emit `<loc>https://brandonwie.dev/posts/</loc>` and
 * `rss.xml` a `<guid>` pointing at the list page, both well-formed XML naming
 * the wrong resource. That is the failure S2 exists to forbid, so the port
 * fails loudly at the derivation instead of passing '' downstream.
 *
 * The trailing `.md` is anchored, where the Svelte expression's
 * `replace('.md', '')` is not. They differ only for a basename that contains
 * `.md` before its extension (`a.mdx.md` -> `a.mdx` here, `ax.md` there); no
 * file in either locale does.
 */
export function postSlugFrom(pathOrGlobKey: string): string {
	const slug = pathOrGlobKey.split('/').pop()!.replace(/\.md$/, '');
	if (slug === '') throw new Error(`post slug is empty; cannot derive one from ${pathOrGlobKey}`);
	return slug;
}

/** Absolute path of `<slug>.md` under a locale, or null. */
export function findPostFile(slug: string, locale: Locale): string | null {
	return listPostFiles(locale).find((file) => file.endsWith(`/${slug}.md`)) ?? null;
}

/** Every slug published in a locale, drafts excluded. */
export function listPostSlugs(locale: Locale): string[] {
	return listPostFiles(locale)
		.map((file) => ({ file, slug: postSlugFrom(file) }))
		.filter(({ file }) => readParsedPost(file).data.draft !== true)
		.map(({ slug }) => slug)
		.sort();
}

/**
 * Load and render one post.
 *
 * Returns null for a missing slug AND for a draft. The SvelteKit loader calls
 * `error(404, ...)` on a draft rather than rendering it, because "retiring a
 * post that failed a content-integrity gate actually withdraws it" — the direct
 * URL has to stop working, not just the listings.
 */
export async function loadPostWithAds(
	slug: string,
	locale: Locale,
	articleAds?: ArticleAdInjectionOptions,
): Promise<LoadedPost | null> {
	const file = findPostFile(slug, locale);
	if (!file) return null;

	const parsed = readParsedPost(file);
	if (parsed.data.draft === true) return null;

	const rendered = await renderMarkdown(parsed, {
		copyLabel: articleCopy(locale).codeCopy,
		articleAds,
	});
	const frontmatter = rendered.frontmatter as unknown as PostFrontmatter;

	return {
		slug,
		locale,
		frontmatter,
		content: rendered.content,
		readingTime: parsed.readingTime,
		headings: rendered.headings,
		hasKoreanTranslation: findPostFile(slug, 'ko') !== null,
		adPlan: rendered.adPlan,
	};
}

export const loadPost = cache((slug: string, locale: Locale) => loadPostWithAds(slug, locale));

export interface PublishedPost {
	slug: string;
	/** Path below the locale root, e.g. `backend/redis-caching-patterns.md`. */
	relativePath: string;
	frontmatter: PostFrontmatter;
	/** Minutes to read the body. */
	readingTime: number;
}

/**
 * Every published post in a locale, in the order the SvelteKit feeds emit them.
 *
 * `src/routes/sitemap.xml/+server.ts` and both `rss.xml` routes iterate the
 * result of `import.meta.glob`, and Vite sorts those keys by path, so the
 * emission order is `<category>/<slug>.md` ascending by code unit -- not slug
 * order (`listPostSlugs`) and not filesystem order (`walk`). Feed and sitemap
 * output keep that order, so it is a contract, not a convenience.
 */
export function listPublishedPosts(locale: Locale): PublishedPost[] {
	const root = join(CONTENT_ROOT, locale);
	return (
		listPostFiles(locale)
			// POSIX separators regardless of host OS: the order and the slug below are
			// contracts against Vite's glob keys, which are always `/`-joined.
			.map((file) => ({ file, relativePath: relative(root, file).split(sep).join('/') }))
			.sort((a, b) =>
				a.relativePath < b.relativePath ? -1 : a.relativePath > b.relativePath ? 1 : 0,
			)
			.map(({ file, relativePath }) => ({ file, relativePath, parsed: readParsedPost(file) }))
			.filter(({ parsed }) => parsed.data.draft !== true)
			.map(({ relativePath, parsed }) => ({
				slug: postSlugFrom(relativePath),
				relativePath,
				frontmatter: parsed.data as PostFrontmatter,
				readingTime: parsed.readingTime,
			}))
	);
}
