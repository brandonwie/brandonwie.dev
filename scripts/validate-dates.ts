#!/usr/bin/env -S pnpm exec tsx
/**
 * Validate frontmatter date consistency across EN and KO posts.
 *
 * Rules:
 *   1. EN posts: updated >= date
 *   2. KO posts: source_slug must reference an existing EN post
 *   3. KO posts: source_updated must match EN's updated
 *   4. KO posts: date must match EN's date
 *   5. KO posts: updated must match EN's updated
 * Every post also needs a readable date (missing-date, invalid-date).
 *
 * Usage:
 *   pnpm validate:dates                       # Report errors, exit 1 if any
 *   pnpm validate:dates:fix                   # Fix rules 4-5 (date, updated) in every KO post
 *   pnpm validate:dates:fix -- --slug=<slug>  # Fix rules 3-5 in the named KO posts (repeatable)
 *
 * source_updated is the signal that a translation is behind its EN post. Only a
 * run that names the post moves it: name a post after you checked its
 * translation against the EN changes. A run without --slug keeps every
 * source-updated-mismatch, lists it with the per-post command, and exits 1.
 *
 * The fixer edits the date characters of each fixed line and keeps every other
 * byte of the file (setFrontmatterDates), then parses the result back before it
 * writes (checkDateWrite).
 *
 * Exit codes: 0 no errors, 1 errors remain, 2 usage error (nothing written).
 */

import { readFileSync, writeFileSync, readdirSync, existsSync, realpathSync } from 'fs';
import { join, basename } from 'path';
import { fileURLToPath } from 'url';
import { isDeepStrictEqual } from 'util';
import matter from 'gray-matter';

const EN_DIR = './src/content/posts/en';
const KO_DIR = './src/content/posts/ko';

/** The frontmatter keys the fixer writes. */
export const DATE_KEYS = ['date', 'updated', 'source_updated'] as const;
export type DateKey = (typeof DATE_KEYS)[number];
export type DateValues = Partial<Record<DateKey, string>>;

/** A run without --slug fixes only these rules: they copy the EN dates. */
const CORPUS_FIX_RULES = new Set(['date-mismatch', 'updated-mismatch']);

const FIX_COMMAND = 'pnpm validate:dates:fix';

const USAGE = [
	'Usage: tsx scripts/validate-dates.ts [--fix [--slug=<slug>]...]',
	'  (no flag)        report errors; exit 1 if any',
	'  --fix            fix date and updated in every KO post; never source_updated',
	'  --slug=<slug>    with --fix: fix date, updated and source_updated in this KO post only',
	'Exit codes: 0 no errors, 1 errors remain, 2 usage error.',
].join('\n');

interface PostMeta {
	slug: string;
	/** Display path, for example ko/backend/some-post.md */
	file: string;
	filePath: string;
	/** YYYY-MM-DD, or null when the value is missing or unreadable */
	date: string | null;
	updated: string | null;
	source_slug: string;
	source_updated: string | null;
	/** missing-date and invalid-date errors found while reading the post */
	problems: ValidationError[];
}

interface ValidationError {
	file: string;
	slug: string;
	rule: string;
	message: string;
	/** The KO frontmatter value that fixes this error; absent when it needs a hand fix */
	fix?: { key: DateKey; value: string };
}

class UsageError extends Error {}

/** Thrown when a file has a shape the line-level writer does not edit. */
export class FrontmatterDateError extends Error {}

/** YYYY-MM-DD (UTC day) of a frontmatter date value, or null when absent or unreadable */
export function normalizeDate(value: unknown): string | null {
	if (!hasValue(value)) return null;
	const d = value instanceof Date ? value : new Date(String(value));
	return Number.isNaN(d.getTime()) ? null : d.toISOString().slice(0, 10);
}

function hasValue(value: unknown): boolean {
	return value !== undefined && value !== null && value !== '';
}

function isYmd(value: string): boolean {
	return /^\d{4}-\d{2}-\d{2}$/.test(value) && normalizeDate(value) === value;
}

/** Scan one locale directory and return slug -> metadata */
function scanPosts(dir: string, locale: 'en' | 'ko'): Map<string, PostMeta> {
	const posts = new Map<string, PostMeta>();
	if (!existsSync(dir)) return posts;

	const categories = readdirSync(dir, { withFileTypes: true })
		.filter((d) => d.isDirectory())
		.map((d) => d.name);

	for (const category of categories) {
		const categoryPath = join(dir, category);
		const files = readdirSync(categoryPath).filter((f) => f.endsWith('.md'));

		for (const name of files) {
			const filePath = join(categoryPath, name);
			const slug = basename(name, '.md');
			const file = `${locale}/${category}/${name}`;
			const { data } = matter(readFileSync(filePath, 'utf-8'));
			const problems: ValidationError[] = [];

			const read = (key: DateKey): string | null => {
				if (!hasValue(data[key])) return null;
				const ymd = normalizeDate(data[key]);
				if (ymd === null) {
					problems.push({
						file,
						slug,
						rule: 'invalid-date',
						message: `${key} (${String(data[key])}) is not a date`,
					});
				}
				return ymd;
			};

			if (!hasValue(data.date)) {
				problems.push({ file, slug, rule: 'missing-date', message: 'no date in frontmatter' });
			}
			const date = read('date');

			posts.set(slug, {
				slug,
				file,
				filePath,
				date,
				// An absent updated falls back to date
				updated: hasValue(data.updated) ? read('updated') : date,
				source_slug: String(data.source_slug || ''),
				source_updated: locale === 'ko' ? read('source_updated') : null,
				problems,
			});
		}
	}

	return posts;
}

/** Run all validation rules */
function validate(
	enPosts: Map<string, PostMeta>,
	koPosts: Map<string, PostMeta>,
): ValidationError[] {
	const errors: ValidationError[] = [];

	// Rule 1: EN updated >= date
	for (const en of enPosts.values()) {
		errors.push(...en.problems);
		if (!en.date || !en.updated) continue;
		if (en.updated < en.date) {
			errors.push({
				file: en.file,
				slug: en.slug,
				rule: 'en-updated-before-date',
				message: `updated (${en.updated}) is before date (${en.date})`,
			});
		}
	}

	for (const ko of koPosts.values()) {
		errors.push(...ko.problems);
		if (!ko.source_slug) continue;

		const en = enPosts.get(ko.source_slug);
		const at = { file: ko.file, slug: ko.slug };

		// Rule 2: source_slug must reference existing EN post
		if (!en) {
			errors.push({
				...at,
				rule: 'orphaned-source-slug',
				message: `source_slug "${ko.source_slug}" has no matching EN post`,
			});
			continue;
		}

		// Rule 3: source_updated must match EN updated
		if (ko.source_updated && en.updated && ko.source_updated !== en.updated) {
			errors.push({
				...at,
				rule: 'source-updated-mismatch',
				message: `source_updated (${ko.source_updated}) != EN updated (${en.updated})`,
				fix: { key: 'source_updated', value: en.updated },
			});
		}

		// Rule 4: KO date must match EN date
		if (ko.date && en.date && ko.date !== en.date) {
			errors.push({
				...at,
				rule: 'date-mismatch',
				message: `KO date (${ko.date}) != EN date (${en.date})`,
				fix: { key: 'date', value: en.date },
			});
		}

		// Rule 5: KO updated must match EN updated
		if (ko.updated && en.updated && ko.updated !== en.updated) {
			errors.push({
				...at,
				rule: 'updated-mismatch',
				message: `KO updated (${ko.updated}) != EN updated (${en.updated})`,
				fix: { key: 'updated', value: en.updated },
			});
		}
	}

	return errors;
}

const FENCE = /^---[ \t]*(\r?\n)?$/;
/**
 * The value forms the writer edits: a bare, single- or double-quoted
 * YYYY-MM-DD with an optional midnight-UTC time, then spaces or a comment.
 */
const DATE_VALUE = /^(["']?)(\d{4}-\d{2}-\d{2})(T00:00:00(?:\.0+)?Z)?\1([ \t]+#.*|[ \t]*)$/;

/**
 * Set top-level date keys of a post's frontmatter, line by line.
 *
 * It replaces only the 10 date characters of each key's line, so the quote
 * style, a midnight-UTC time, a trailing comment, the line ending and the key
 * order stay as they were. The YAML type of the value (date or string) stays
 * too: article-contract.ts turns a date into an ISO timestamp for the JSON-LD
 * and keeps a string as it is. An absent updated is inserted just before the
 * closing fence as updated: "YYYY-MM-DD".
 *
 * Throws FrontmatterDateError for a shape it does not edit: no frontmatter
 * block, a key that occurs twice or is quoted, a value that is not a plain
 * date (a block scalar, an alias, a tag, a time other than midnight UTC), an
 * absent date or source_updated, or a new value that is not YYYY-MM-DD.
 */
export function setFrontmatterDates(raw: string, values: DateValues): string {
	// gray-matter reads past a leading byte order mark: keep the mark, edit the rest
	const bom = raw.startsWith('\uFEFF') ? '\uFEFF' : '';
	const lines = raw.slice(bom.length).split(/(?<=\n)/);
	if (!FENCE.test(lines[0] ?? '')) {
		throw new FrontmatterDateError('no frontmatter block: the file does not start with ---');
	}
	const end = lines.findIndex((line, i) => i > 0 && FENCE.test(line));
	if (end < 0) throw new FrontmatterDateError('the frontmatter block has no closing ---');
	const eol = lines[0].endsWith('\r\n') ? '\r\n' : '\n';
	const inserts: string[] = [];

	for (const key of DATE_KEYS) {
		const ymd = values[key];
		if (ymd === undefined) continue;
		if (!isYmd(ymd)) throw new FrontmatterDateError(`${key}: ${ymd} is not a YYYY-MM-DD date`);

		const keyLine = new RegExp(`^["']?${key}["']?[ \\t]*:`);
		const hits: number[] = [];
		for (let i = 1; i < end; i++) if (keyLine.test(lines[i])) hits.push(i);
		if (hits.length > 1) {
			throw new FrontmatterDateError(`${key} occurs ${hits.length} times in the frontmatter`);
		}
		if (hits.length === 0) {
			if (key !== 'updated') {
				throw new FrontmatterDateError(`${key} is not a top-level line of the frontmatter`);
			}
			inserts.push(`updated: "${ymd}"${eol}`);
			continue;
		}

		const line = lines[hits[0]];
		const parts = new RegExp(`^(${key}[ \\t]*:[ \\t]*)(.*?)(\\r?\\n)?$`).exec(line);
		if (!parts) throw new FrontmatterDateError(`${key}: the key is quoted`);
		const value = DATE_VALUE.exec(parts[2]);
		if (!value) {
			throw new FrontmatterDateError(`${key}: ${JSON.stringify(parts[2])} is not a plain date`);
		}
		const [, quote, , time = '', tail] = value;
		lines[hits[0]] = parts[1] + quote + ymd + time + quote + tail + (parts[3] ?? '');
	}

	lines.splice(end, 0, ...inserts);
	return bom + lines.join('');
}

/**
 * Parse a file before and after setFrontmatterDates and confirm that only the
 * keys in values changed: each to its new day and with its YAML type kept.
 * The body and every other key must be equal. Throws FrontmatterDateError.
 */
export function checkDateWrite(before: string, after: string, values: DateValues): void {
	const a = matter(before);
	const b = parseEdited(after);
	if (a.content !== b.content) throw new FrontmatterDateError('the post body would change');

	const typeOf = (v: unknown) => (v instanceof Date ? 'date' : typeof v);
	const keys = new Set([...Object.keys(a.data), ...Object.keys(b.data), ...Object.keys(values)]);
	for (const key of keys) {
		const target = values[key as DateKey];
		if (target === undefined) {
			if (!isDeepStrictEqual(a.data[key], b.data[key])) {
				throw new FrontmatterDateError(`${key} would change`);
			}
			continue;
		}
		if (normalizeDate(b.data[key]) !== target) {
			throw new FrontmatterDateError(`${key} would read ${String(b.data[key])}, not ${target}`);
		}
		if (key in a.data && typeOf(a.data[key]) !== typeOf(b.data[key])) {
			throw new FrontmatterDateError(`${key} would change its YAML type`);
		}
	}
}

/** Parse an edited file; a YAML error is a refusal too, so one file cannot stop the run */
function parseEdited(text: string): matter.GrayMatterFile<string> {
	try {
		return matter(text);
	} catch (err) {
		const reason = (err instanceof Error ? err.message : String(err)).split('\n')[0];
		throw new FrontmatterDateError(
			`the edited frontmatter does not parse: ${reason.replace(/:$/, '')}`,
		);
	}
}

/** Collect the KO values to write, by slug: every fixable rule for the named slugs, else rules 4-5 */
function selectFixes(errors: ValidationError[], slugs: string[]): Map<string, DateValues> {
	const fixes = new Map<string, DateValues>();
	for (const err of errors) {
		if (!err.fix) continue;
		if (slugs.length > 0 ? !slugs.includes(err.slug) : !CORPUS_FIX_RULES.has(err.rule)) continue;
		const values = fixes.get(err.slug) ?? {};
		values[err.fix.key] = err.fix.value;
		fixes.set(err.slug, values);
	}
	return fixes;
}

/**
 * Write the selected values. A file the writer refuses is left as it is, and
 * its reason is returned by display path for the report.
 */
function applyFixes(
	fixes: Map<string, DateValues>,
	koPosts: Map<string, PostMeta>,
): { written: number; refused: Map<string, string> } {
	let written = 0;
	const refused = new Map<string, string>();
	for (const [slug, values] of fixes) {
		const ko = koPosts.get(slug);
		if (!ko) continue;
		const raw = readFileSync(ko.filePath, 'utf-8');
		let next: string;
		try {
			next = setFrontmatterDates(raw, values);
			checkDateWrite(raw, next, values);
		} catch (err) {
			if (!(err instanceof FrontmatterDateError)) throw err;
			console.log(`  ❌ Not written: ${ko.file}: ${err.message}. Fix it by hand.`);
			refused.set(ko.file, err.message);
			continue;
		}
		if (next === raw) continue;
		writeFileSync(ko.filePath, next);
		written++;
		const changes = DATE_KEYS.filter((k) => values[k]).map((k) => `${k}: ${values[k]}`);
		console.log(`  ✅ Fixed: ${ko.file} → ${changes.join(', ')}`);
	}
	return { written, refused };
}

/**
 * Print the errors in three groups, each with what to do next. Every error of a
 * file the writer refused (by display path) needs a hand fix: the fixer would
 * refuse that file again.
 */
function report(errors: ValidationError[], refused: Map<string, string>): void {
	const byHand = (e: ValidationError) => !e.fix || refused.has(e.file);
	const manual = errors.filter(byHand);
	const corpus = errors.filter((e) => !byHand(e) && CORPUS_FIX_RULES.has(e.rule));
	const review = errors.filter((e) => !byHand(e) && !CORPUS_FIX_RULES.has(e.rule));

	if (manual.length > 0) {
		console.log('❌ Errors (manual fix required):\n');
		for (const err of manual) {
			console.log(`  ${err.file}`);
			console.log(`    [${err.rule}] ${err.message}`);
			const reason = refused.get(err.file);
			if (reason) console.log(`    → ${FIX_COMMAND} does not write this file: ${reason}`);
			console.log('');
		}
	}

	if (corpus.length > 0) {
		console.log(`⚠️  Fixable with ${FIX_COMMAND} (${corpus.length}):\n`);
		for (const err of corpus) {
			console.log(`  ${err.file}`);
			console.log(`    [${err.rule}] ${err.message}\n`);
		}
	}

	if (review.length > 0) {
		console.log(
			`🔎 Translation behind its EN post (${review.length}); ${FIX_COMMAND} alone keeps these:\n`,
		);
		for (const err of review) {
			console.log(`  ${err.file}`);
			console.log(`    [${err.rule}] ${err.message}`);
			console.log(`    → review the translation, then run: ${FIX_COMMAND} -- --slug=${err.slug}\n`);
		}
	}
}

export function parseArgs(args: string[]): { fix: boolean; slugs: string[]; help: boolean } {
	const options = { fix: false, slugs: [] as string[], help: false };
	for (const arg of args) {
		// pnpm passes the -- of "pnpm validate:dates:fix -- --slug=x" through
		if (arg === '--') continue;
		if (arg === '--fix') options.fix = true;
		else if (arg === '--help' || arg === '-h') options.help = true;
		else if (arg.startsWith('--slug=')) {
			const slug = arg.slice('--slug='.length);
			if (!slug) throw new UsageError('--slug= needs a slug');
			if (!options.slugs.includes(slug)) options.slugs.push(slug);
		} else if (arg === '--slug') throw new UsageError('write the slug as --slug=<slug>');
		else throw new UsageError(`unknown argument: ${arg}`);
	}
	if (options.slugs.length > 0 && !options.fix) throw new UsageError('--slug needs --fix');
	return options;
}

function main(args: string[]): number {
	let options: ReturnType<typeof parseArgs>;
	try {
		options = parseArgs(args);
	} catch (err) {
		if (!(err instanceof UsageError)) throw err;
		console.error(`validate-dates: ${err.message}\n\n${USAGE}`);
		return 2;
	}
	if (options.help) {
		console.log(USAGE);
		return 0;
	}

	console.log('\n📋 Frontmatter Date Validation\n');
	console.log('='.repeat(50));

	const enPosts = scanPosts(EN_DIR, 'en');
	const koPosts = scanPosts(KO_DIR, 'ko');

	console.log(`\n  Scanned: ${enPosts.size} EN posts, ${koPosts.size} KO posts\n`);

	const unknown = options.slugs.filter((slug) => !koPosts.has(slug));
	if (unknown.length > 0) {
		console.error(`validate-dates: no KO post has the slug ${unknown.join(', ')}; nothing written`);
		return 2;
	}

	let errors = validate(enPosts, koPosts);
	let refused = new Map<string, string>();

	if (options.fix) {
		const fixes = selectFixes(errors, options.slugs);
		for (const slug of options.slugs) {
			if (!fixes.has(slug)) console.log(`  · ${slug}: no fixable error`);
		}
		if (fixes.size > 0) {
			console.log('🔧 Applying fixes...\n');
			const result = applyFixes(fixes, koPosts);
			refused = result.refused;
			console.log(`\n  Fixed ${result.written} file(s).\n`);
			if (result.written > 0) errors = validate(scanPosts(EN_DIR, 'en'), scanPosts(KO_DIR, 'ko'));
		}
	}

	if (errors.length === 0) {
		console.log('  ✅ All dates consistent — no errors found.\n');
		return 0;
	}

	report(errors, refused);
	console.log('='.repeat(50));
	console.log(`\n  Total: ${errors.length} error(s)\n`);
	return 1;
}

/** Run main only when this file is the entry point, not when a test imports it */
function isEntryPoint(): boolean {
	if (!process.argv[1]) return false;
	try {
		return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
	} catch {
		return false;
	}
}

// exitCode, not process.exit(): exit() can cut off output still queued for a pipe
if (isEntryPoint()) process.exitCode = main(process.argv.slice(2));
