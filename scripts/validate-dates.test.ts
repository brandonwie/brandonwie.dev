/**
 * Tests of the date validator and its line-level frontmatter writer: unit tests
 * of setFrontmatterDates, checkDateWrite and parseArgs, then end-to-end runs of
 * the script on a temporary corpus (cwd set to a temp folder that holds
 * src/content/posts/{en,ko}).
 *
 * Run: pnpm exec tsx --test scripts/validate-dates.test.ts. `pnpm test:scripts`
 * runs it with audit-posts.test.ts; CI and the pre-push hook run that script.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import matter from 'gray-matter';
import {
	FrontmatterDateError,
	checkDateWrite,
	parseArgs,
	setFrontmatterDates,
	type DateValues,
} from './validate-dates';

/** Replace exactly one occurrence of from, so an expected text names its one change */
function swap(text: string, from: string, to: string): string {
	assert.equal(text.split(from).length, 2, `expected one ${JSON.stringify(from)}`);
	return text.replace(from, () => to);
}

/** Write with the parse-back check, as the script does */
function fix(raw: string, values: DateValues): string {
	const out = setFrontmatterDates(raw, values);
	checkDateWrite(raw, out, values);
	return out;
}

// A KO post with the shapes the writer must keep: a folded description, a flow
// list, a comment line, a trailing comment, quoted and unquoted URLs, an
// unquoted translation_date, a nested updated key and an updated line in the body.
const POST = [
	'---',
	'title: "제목"',
	'description: >-',
	'  A folded description',
	'  over two lines',
	'date: 2026-01-10T00:00:00.000Z',
	"updated: '2026-02-01' # keep this comment",
	'tags: [redis, cache]',
	'# a comment line',
	'category: backend',
	'lang: ko',
	'source_slug: some-post',
	'source_updated: "2026-02-01"',
	'translation_date: 2026-02-02',
	'links:',
	'  - url: https://example.com/a',
	"  - url: 'https://example.com/b'",
	'meta:',
	'  updated: 2020-01-01',
	'draft: false',
	'---',
	'',
	'Body text.',
	'updated: 1999-01-01',
	'',
].join('\n');

test('changes only the date characters of each named key', () => {
	assert.equal(
		fix(POST, { date: '2026-03-04' }),
		swap(POST, 'date: 2026-01-10T00:00:00.000Z', 'date: 2026-03-04T00:00:00.000Z'),
	);
	assert.equal(
		fix(POST, { updated: '2026-03-04' }),
		swap(POST, "updated: '2026-02-01' # keep", "updated: '2026-03-04' # keep"),
	);
	assert.equal(
		fix(POST, { source_updated: '2026-03-04' }),
		swap(POST, 'source_updated: "2026-02-01"', 'source_updated: "2026-03-04"'),
	);
	const all = fix(POST, {
		date: '2026-03-04',
		updated: '2026-03-05',
		source_updated: '2026-03-06',
	});
	assert.equal(all.length, POST.length);
	const changed: number[] = [];
	for (let i = 0; i < POST.length; i++) if (POST[i] !== all[i]) changed.push(i);
	assert.ok(changed.length > 0 && changed.length <= 30, `${changed.length} characters changed`);
	for (const i of changed)
		assert.match(
			POST.slice(POST.lastIndexOf('\n', i) + 1, i),
			/^(date|updated|source_updated): ['"]?[\d-]*$/,
		);
});

test('keeps each value shape and its YAML type', () => {
	const shapes = [
		'2026-01-01',
		"'2026-01-01'",
		'"2026-01-01"',
		'2026-01-01T00:00:00.000Z',
		'2026-01-01T00:00:00Z',
		'"2026-01-01T00:00:00.000Z"',
		'2026-01-01  # comment',
		'2026-01-01   ',
	];
	for (const shape of shapes) {
		const raw = `---\ntitle: x\nupdated: ${shape}\n---\nbody\n`;
		const out = fix(raw, { updated: '2027-12-31' });
		assert.equal(out, raw.replace('2026-01-01', '2027-12-31'), shape);
		const before = matter(raw).data.updated;
		const after = matter(out).data.updated;
		assert.equal(after instanceof Date, before instanceof Date, shape);
		assert.equal(typeof after, typeof before, shape);
	}
});

test('keeps CRLF, a byte order mark, a spaced key and a missing final newline', () => {
	const crlf =
		'---\r\ntitle: x\r\ndate: "2026-01-01" # keep\r\nupdated: 2026-01-01T00:00:00.000Z\r\n---\r\nbody\r\n';
	assert.equal(
		fix(crlf, { date: '2026-02-02', updated: '2026-03-03' }),
		crlf.replace('"2026-01-01"', '"2026-02-02"').replace('2026-01-01T', '2026-03-03T'),
	);
	const spaced = '---\ndate :  2026-01-01\n---\nbody';
	assert.equal(fix(spaced, { date: '2026-02-02' }), '---\ndate :  2026-02-02\n---\nbody');
	const bom = '\uFEFF---\ndate: 2026-01-01\n---\nbody\n';
	assert.equal(fix(bom, { date: '2026-02-02' }), '\uFEFF---\ndate: 2026-02-02\n---\nbody\n');
});

test('inserts an absent updated just before the closing fence', () => {
	const raw = '---\ntitle: x\ndate: 2026-01-01\ntags: [a, b]\n---\nbody\n';
	assert.equal(
		fix(raw, { updated: '2026-03-03' }),
		'---\ntitle: x\ndate: 2026-01-01\ntags: [a, b]\nupdated: "2026-03-03"\n---\nbody\n',
	);
	const crlf = '---\r\ntitle: x\r\n---\r\nbody\r\n';
	assert.equal(
		fix(crlf, { updated: '2026-03-03' }),
		'---\r\ntitle: x\r\nupdated: "2026-03-03"\r\n---\r\nbody\r\n',
	);
});

test('leaves a nested key and a body line alone', () => {
	const out = fix(POST, { updated: '2026-03-04' });
	assert.ok(out.includes('  updated: 2020-01-01\n'));
	assert.ok(out.endsWith('Body text.\nupdated: 1999-01-01\n'));
	assert.equal(matter(out).content, matter(POST).content);
	assert.equal(matter(out).data.meta.updated.toISOString(), '2020-01-01T00:00:00.000Z');
});

test('is idempotent, and writing the current values changes no byte', () => {
	const values = { date: '2026-03-04', updated: '2026-03-05', source_updated: '2026-03-06' };
	const once = fix(POST, values);
	assert.equal(fix(once, values), once);
	assert.equal(
		fix(POST, { date: '2026-01-10', updated: '2026-02-01', source_updated: '2026-02-01' }),
		POST,
	);
});

test('refuses shapes it does not edit', () => {
	const cases: [string, string, DateValues][] = [
		[
			'duplicate key',
			'---\nupdated: 2026-01-01\nupdated: 2026-01-02\n---\n',
			{ updated: '2026-03-03' },
		],
		['offset timestamp', '---\ndate: 2026-01-01T09:00:00+09:00\n---\n', { date: '2026-03-03' }],
		['non-midnight time', '---\ndate: 2026-01-01T12:00:00Z\n---\n', { date: '2026-03-03' }],
		['block scalar', '---\nupdated: >-\n  2026-01-01\n---\n', { updated: '2026-03-03' }],
		['empty value', '---\nupdated:\n---\n', { updated: '2026-03-03' }],
		['alias', '---\nx: &d 2026-01-01\nupdated: *d\n---\n', { updated: '2026-03-03' }],
		['tag', '---\nupdated: !!str 2026-01-01\n---\n', { updated: '2026-03-03' }],
		['quoted key', '---\n"updated": 2026-01-01\n---\n', { updated: '2026-03-03' }],
		['absent date', '---\ntitle: x\n---\n', { date: '2026-03-03' }],
		['absent source_updated', '---\ntitle: x\n---\n', { source_updated: '2026-03-03' }],
		['no frontmatter', 'title: x\n', { updated: '2026-03-03' }],
		['unclosed frontmatter', '---\nupdated: 2026-01-01\n', { updated: '2026-03-03' }],
		['bad new value', '---\nupdated: 2026-01-01\n---\n', { updated: '2026-1-1' }],
		['impossible new day', '---\nupdated: 2026-01-01\n---\n', { updated: '2026-02-30' }],
	];
	for (const [name, raw, values] of cases) {
		assert.throws(() => setFrontmatterDates(raw, values), FrontmatterDateError, name);
	}
});

test('the parse-back check refuses a write that changes anything else', () => {
	const values = { updated: '2026-03-04' };
	const good = setFrontmatterDates(POST, values);
	assert.doesNotThrow(() => checkDateWrite(POST, good, values));
	const cases: [string, string][] = [
		['body', good.replace('Body text.', 'Body text!')],
		['other key', good.replace('category: backend', 'category: frontend')],
		['type', good.replace('date: 2026-01-10T00:00:00.000Z', 'date: "2026-01-10T00:00:00.000Z"')],
		['fixed key type', good.replace("updated: '2026-03-04'", 'updated: 2026-03-04')],
		['wrong day', good.replace("'2026-03-04'", "'2026-03-05'")],
		['unparsable', good.replace('tags: [redis, cache]', 'tags: [redis, cache')],
	];
	for (const [name, after] of cases) {
		assert.throws(() => checkDateWrite(POST, after, values), FrontmatterDateError, name);
	}
});

test('parseArgs ignores a bare --, repeats --slug and rejects misuse', () => {
	assert.deepEqual(parseArgs([]), { fix: false, slugs: [], help: false });
	assert.deepEqual(parseArgs(['--fix', '--', '--slug=a', '--slug=b', '--slug=a']), {
		fix: true,
		slugs: ['a', 'b'],
		help: false,
	});
	for (const args of [
		['--slug=a'],
		['--fix', '--slug'],
		['--fix', '--slug='],
		['--bogus'],
		['a'],
	]) {
		assert.throws(() => parseArgs(args), /slug|unknown/, args.join(' '));
	}
});

// End-to-end: run the script as a subprocess on a temporary corpus.

const SCRIPT = fileURLToPath(new URL('./validate-dates.ts', import.meta.url));
const TSX_CLI = createRequire(import.meta.url).resolve('tsx/cli');

function enPost(date: string, updated: string): string {
	return `---\ntitle: "EN"\ndate: ${date}\nupdated: "${updated}"\nlang: en\n---\n\nEnglish body.\n`;
}

/** A KO post in the corpus' own shapes: a bare timestamp date, single-quoted dates */
function koPost(slug: string, date: string, updated: string | null, sourceUpdated: string): string {
	return [
		'---',
		"title: '한국어'",
		'description: >-',
		'  접힌 설명',
		`date: ${date}T00:00:00.000Z`,
		...(updated === null ? [] : [`updated: '${updated}'`]),
		'tags: [a, b]',
		'lang: ko',
		`source_slug: ${slug}`,
		`source_updated: '${sourceUpdated}'`,
		'translation_date: 2026-01-20',
		'---',
		'',
		'한국어 본문.',
		'',
	].join('\n');
}

/** Build a corpus in a new temp folder; files maps en|ko/category/slug.md to text */
function corpus(files: Record<string, string>): string {
	const root = mkdtempSync(join(tmpdir(), 'validate-dates-'));
	for (const [path, text] of Object.entries(files)) {
		const full = join(root, 'src/content/posts', path);
		mkdirSync(dirname(full), { recursive: true });
		writeFileSync(full, text);
	}
	return root;
}

function read(root: string, path: string): string {
	return readFileSync(join(root, 'src/content/posts', path), 'utf-8');
}

/** Every file of the corpus, by path, for a no-write check */
function snapshot(root: string): Record<string, string> {
	const out: Record<string, string> = {};
	const base = join(root, 'src/content/posts');
	for (const entry of readdirSync(base, { recursive: true, withFileTypes: true })) {
		if (!entry.isFile()) continue;
		const full = join(entry.parentPath, entry.name);
		out[full.slice(base.length + 1)] = readFileSync(full, 'utf-8');
	}
	return out;
}

function run(root: string, ...args: string[]) {
	const result = spawnSync(process.execPath, [TSX_CLI, SCRIPT, ...args], {
		cwd: root,
		encoding: 'utf-8',
	});
	return { code: result.status, out: result.stdout + result.stderr };
}

/**
 * alpha: the EN post moved its updated (rules 3 and 5 fire).
 * beta: the KO date differs from the EN date (rule 4).
 * gamma: consistent.
 */
function staleCorpus(): string {
	return corpus({
		'en/backend/alpha.md': enPost('2026-01-10', '2026-03-01'),
		'ko/backend/alpha.md': koPost('alpha', '2026-01-10', '2026-02-01', '2026-02-01'),
		'en/backend/beta.md': enPost('2026-01-05', '2026-01-05'),
		'ko/backend/beta.md': koPost('beta', '2026-01-04', '2026-01-05', '2026-01-05'),
		'en/backend/gamma.md': enPost('2026-01-07', '2026-01-08'),
		'ko/backend/gamma.md': koPost('gamma', '2026-01-07', '2026-01-08', '2026-01-08'),
	});
}

function withCorpus(make: () => string, body: (root: string) => void): void {
	const root = make();
	try {
		body(root);
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
}

test('e2e: without --fix it reports every error, writes nothing and exits 1', () => {
	withCorpus(staleCorpus, (root) => {
		const before = snapshot(root);
		const { code, out } = run(root);
		assert.equal(code, 1, out);
		for (const rule of ['source-updated-mismatch', 'updated-mismatch', 'date-mismatch']) {
			assert.ok(out.includes(`[${rule}]`), rule);
		}
		assert.ok(out.includes('pnpm validate:dates:fix -- --slug=alpha'), out);
		assert.deepEqual(snapshot(root), before);
	});
});

test('e2e: --fix alone fixes date and updated but keeps the staleness signal', () => {
	withCorpus(staleCorpus, (root) => {
		const before = snapshot(root);
		const { code, out } = run(root, '--fix');
		assert.equal(code, 1, out);
		assert.equal(
			read(root, 'ko/backend/alpha.md'),
			swap(before['ko/backend/alpha.md'], "\nupdated: '2026-02-01'", "\nupdated: '2026-03-01'"),
		);
		assert.equal(
			read(root, 'ko/backend/beta.md'),
			swap(before['ko/backend/beta.md'], 'date: 2026-01-04T', 'date: 2026-01-05T'),
		);
		assert.equal(read(root, 'ko/backend/gamma.md'), before['ko/backend/gamma.md']);
		assert.ok(out.includes('[source-updated-mismatch]'), out);
		assert.ok(
			out.includes('review the translation, then run: pnpm validate:dates:fix -- --slug=alpha'),
			out,
		);
		assert.ok(!out.includes('[updated-mismatch]') && !out.includes('[date-mismatch]'), out);

		// Then the reviewed post is named, as the hint says.
		const named = run(root, '--fix', '--', '--slug=alpha');
		assert.equal(named.code, 0, named.out);
		assert.equal(
			read(root, 'ko/backend/alpha.md'),
			swap(
				swap(before['ko/backend/alpha.md'], "\nupdated: '2026-02-01'", "\nupdated: '2026-03-01'"),
				"source_updated: '2026-02-01'",
				"source_updated: '2026-03-01'",
			),
		);
	});
});

test('e2e: --fix --slug fixes all three keys of the named post only', () => {
	withCorpus(staleCorpus, (root) => {
		const before = snapshot(root);
		const { code, out } = run(root, '--fix', '--slug=alpha');
		assert.equal(code, 1, out); // beta still has its date-mismatch
		assert.equal(
			read(root, 'ko/backend/alpha.md'),
			swap(
				swap(before['ko/backend/alpha.md'], "\nupdated: '2026-02-01'", "\nupdated: '2026-03-01'"),
				"source_updated: '2026-02-01'",
				"source_updated: '2026-03-01'",
			),
		);
		assert.equal(read(root, 'ko/backend/beta.md'), before['ko/backend/beta.md']);
		assert.equal(read(root, 'ko/backend/gamma.md'), before['ko/backend/gamma.md']);
		assert.ok(out.includes('[date-mismatch]'), out);
	});
});

test('e2e: usage errors exit 2 and write nothing', () => {
	withCorpus(staleCorpus, (root) => {
		const before = snapshot(root);
		for (const args of [
			['--slug=alpha'],
			['--fix', '--slug=nope'],
			['--bogus'],
			['--fix', '--slug'],
		]) {
			const { code, out } = run(root, ...args);
			assert.equal(code, 2, `${args.join(' ')}: ${out}`);
		}
		assert.deepEqual(snapshot(root), before);
	});
});

test('e2e: a consistent corpus passes, and --fix changes no byte', () => {
	const consistent = () =>
		corpus({
			'en/backend/gamma.md': enPost('2026-01-07', '2026-01-08'),
			'ko/backend/gamma.md': koPost('gamma', '2026-01-07', '2026-01-08', '2026-01-08'),
		});
	withCorpus(consistent, (root) => {
		const before = snapshot(root);
		assert.equal(run(root).code, 0);
		const { code, out } = run(root, '--fix');
		assert.equal(code, 0, out);
		assert.deepEqual(snapshot(root), before);
	});
});

test('e2e: --fix writes what it can and lists each refused file for a hand fix', () => {
	// The writer refuses delta (a block scalar). zeta (a flow mapping) no longer
	// parses after the insert. eta's only updated line is inside its quoted
	// title, so the parse-back check refuses the edit. The run goes on past each
	// refusal: gamma gets an inserted updated, and theta keeps its byte order mark.
	const refused: Record<string, string> = {
		'ko/backend/delta.md': swap(
			koPost('delta', '2026-01-07', '2026-01-08', '2026-01-08'),
			"\nupdated: '2026-01-08'",
			'\nupdated: >-\n  2026-01-08',
		),
		'ko/backend/eta.md':
			'---\ntitle: "first line\nupdated: 2026-01-07\n  end"\ndate: 2026-01-07\nsource_slug: eta\n---\n',
		'ko/backend/zeta.md': '---\n{title: z, date: 2026-01-07, source_slug: zeta}\n---\n',
	};
	const make = () =>
		corpus({
			...Object.fromEntries(
				['gamma', 'delta', 'eta', 'theta', 'zeta'].map((slug) => [
					`en/backend/${slug}.md`,
					enPost('2026-01-07', '2026-01-09'),
				]),
			),
			'ko/backend/gamma.md': koPost('gamma', '2026-01-07', null, '2026-01-09'),
			'ko/backend/theta.md': `\uFEFF${koPost('theta', '2026-01-07', '2026-01-08', '2026-01-09')}`,
			...refused,
		});
	withCorpus(make, (root) => {
		const before = snapshot(root);
		const { code, out } = run(root, '--fix');
		assert.equal(code, 1, out);
		assert.equal(
			read(root, 'ko/backend/gamma.md'),
			swap(before['ko/backend/gamma.md'], '\n---\n', '\nupdated: "2026-01-09"\n---\n'),
		);
		assert.equal(
			read(root, 'ko/backend/theta.md'),
			swap(before['ko/backend/theta.md'], "\nupdated: '2026-01-08'", "\nupdated: '2026-01-09'"),
		);
		const manual = out.indexOf('manual fix required');
		assert.ok(manual > 0 && !out.includes('Fixable with'), out);
		for (const [path, reason] of [
			['ko/backend/delta.md', 'is not a plain date'],
			['ko/backend/eta.md', 'title would change'],
			['ko/backend/zeta.md', 'the edited frontmatter does not parse'],
		]) {
			assert.equal(read(root, path), refused[path], path);
			assert.ok(out.includes(`Not written: ${path}: `) && out.includes(reason), `${path}: ${out}`);
			assert.ok(out.indexOf(path, manual) > manual, `${path} is not in the manual group: ${out}`);
		}
	});
});

test('e2e: a post with no date is reported, not a crash', () => {
	const make = () =>
		corpus({
			'en/backend/gamma.md': enPost('2026-01-07', '2026-01-08'),
			'ko/backend/gamma.md': swap(
				koPost('gamma', '2026-01-07', '2026-01-08', '2026-01-08'),
				'date: 2026-01-07T00:00:00.000Z\n',
				'',
			),
			'en/backend/epsilon.md': '---\ntitle: "EN"\nlang: en\n---\n\nNo date.\n',
		});
	withCorpus(make, (root) => {
		const { code, out } = run(root);
		assert.equal(code, 1, out);
		assert.ok(out.includes('ko/backend/gamma.md') && out.includes('[missing-date]'), out);
		assert.ok(out.includes('en/backend/epsilon.md'), out);
		assert.ok(!out.includes('RangeError'), out);
	});
});
