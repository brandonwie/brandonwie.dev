#!/usr/bin/env node
/**
 * Deterministic architectural boundary & shrinking-ratchet guardrail for brandonwie.dev.
 *
 * Boundaries:
 *   1. server-first-routes: no `next/app/**\/page.tsx` or `layout.tsx` may be `'use client'`.
 *   2. wire-isolation (ADR 0003): only wire routes & wire modules may import `@/wire/*`,
 *      `@/components/wire/*`, or `wire.css`.
 *
 * Shrinking ratchets (counts in scripts/guardrails-baseline.json may only go down):
 *   - raw-use-effect outside custom hooks (`next/src/hooks/` or `use*.ts(x)`)
 *   - raw-timer (`setTimeout`/`setInterval`) outside custom hooks
 *   - lint-disable (`eslint-disable`, `oxlint-disable`, `@ts-ignore`, `@ts-expect-error`)
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BASELINE_PATH = path.join(ROOT, 'scripts', 'guardrails-baseline.json');

const SCAN_ROOTS = ['next/app', 'next/src', 'src'];
const CODE_EXTS = new Set(['.ts', '.tsx', '.js', '.jsx', '.mjs']);
const SKIP_DIRS = new Set(['node_modules', '.next', 'build', 'paraglide', '.worktrees']);

const WIRE_OWNERS = [
	'next/src/wire/',
	'next/src/components/wire/',
	'next/app/(en)/wire/',
	'next/app/(ko)/ko/wire/',
];

const PATTERNS = {
	'raw-use-effect': {
		regex: /\buseEffect\s*\(/g,
		skipCustomHooks: true,
		guidance: 'extract side effects into a custom hook (use*.ts) or derive state during render',
	},
	'raw-timer': {
		regex: /\b(?:setTimeout|setInterval)\s*\(/g,
		skipCustomHooks: true,
		guidance: 'encapsulate timers inside a custom hook with cleanup instead of inline calls',
	},
	'lint-disable': {
		regex:
			/\b(?:eslint-disable(?:-next-line|-line)?|oxlint-disable(?:-next-line|-line)?)\b|@ts-(?:ignore|expect-error)\b/g,
		skipCustomHooks: false,
		guidance: 'fix the underlying lint or type error instead of adding a new suppression',
	},
};

function walkFiles(dir, out = []) {
	if (!fs.existsSync(dir)) return out;
	for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
		if (SKIP_DIRS.has(entry.name)) continue;
		const full = path.join(dir, entry.name);
		if (entry.isDirectory()) {
			walkFiles(full, out);
		} else if (entry.isFile() && CODE_EXTS.has(path.extname(entry.name))) {
			out.push(full);
		}
	}
	return out;
}

function isCustomHookFile(rel) {
	const base = path.basename(rel);
	return rel.startsWith('next/src/hooks/') || /^use[A-Z].*\.[tj]sx?$/.test(base);
}

function isWireOwner(rel) {
	return WIRE_OWNERS.some((prefix) => rel.startsWith(prefix));
}

function checkBoundaries(files) {
	const errors = [];
	const wireImportRe =
		/(?:import|export)\s+(?:[^'"]*?\s+from\s+)?['"]([^'"]*(?:@\/wire\/|@\/components\/wire\/|\/wire\.css|\/wire\/)[^'"]*)['"]/g;
	const dynamicWireRe =
		/import\s*\(\s*['"]([^'"]*(?:@\/wire\/|@\/components\/wire\/|\/wire\.css)[^'"]*)['"]\s*\)/g;

	for (const file of files) {
		const rel = path.relative(ROOT, file).replace(/\\/g, '/');
		const text = fs.readFileSync(file, 'utf8');

		if (rel.startsWith('next/app/') && (rel.endsWith('/page.tsx') || rel.endsWith('/layout.tsx'))) {
			const head = text
				.replace(/^\/\*[\s\S]*?\*\/\s*/g, '')
				.replace(/^(?:\/\/[^\n]*\n\s*)*/g, '')
				.trimStart();
			if (/^['"]use client['"]\s*;?/.test(head)) {
				errors.push(
					`[server-first-routes] ${rel}: pages and layouts must stay React Server Components; move 'use client' to a leaf component`,
				);
			}
		}

		if (!isWireOwner(rel)) {
			for (const regex of [wireImportRe, dynamicWireRe]) {
				regex.lastIndex = 0;
				let match;
				while ((match = regex.exec(text)) !== null) {
					const line = text.slice(0, match.index).split('\n').length;
					errors.push(
						`[wire-isolation] ${rel}:${line} imports \`${match[1]}\`: keep AI Wire code isolated to wire routes and next/src/{wire,components/wire} (ADR 0003)`,
					);
				}
			}
		}
	}

	return errors;
}

function scanRatchets(files) {
	const counts = {};
	for (const file of files) {
		const rel = path.relative(ROOT, file).replace(/\\/g, '/');
		if (rel.endsWith('.test.ts') || rel.endsWith('.test.tsx')) continue;
		const text = fs.readFileSync(file, 'utf8');
		const hookFile = isCustomHookFile(rel);

		for (const [kind, spec] of Object.entries(PATTERNS)) {
			if (spec.skipCustomHooks && hookFile) continue;
			const matches = text.match(spec.regex);
			if (matches && matches.length > 0) {
				counts[`${kind}\t${rel}`] = matches.length;
			}
		}
	}
	return Object.fromEntries(Object.entries(counts).sort(([a], [b]) => a.localeCompare(b)));
}

function main() {
	const update = process.argv.includes('--update-baseline');
	const files = SCAN_ROOTS.flatMap((dir) => walkFiles(path.join(ROOT, dir))).sort();
	const boundaryErrors = checkBoundaries(files);
	const actual = scanRatchets(files);

	if (update) {
		const payload = {
			note: 'Shrinking ratchet baseline for brandonwie.dev. Counts may only decrease.',
			counts: actual,
		};
		fs.writeFileSync(BASELINE_PATH, `${JSON.stringify(payload, null, '\t')}\n`, 'utf8');
		const total = Object.values(actual).reduce((acc, n) => acc + n, 0);
		console.log(
			`check-code-guardrails: wrote ${Object.keys(actual).length} baseline entries (${total} total)`,
		);
		process.exit(boundaryErrors.length > 0 ? 1 : 0);
	}

	const problems = [...boundaryErrors];
	if (!fs.existsSync(BASELINE_PATH)) {
		console.error(
			'check-code-guardrails: missing scripts/guardrails-baseline.json; run with --update-baseline',
		);
		process.exit(2);
	}

	const baseline = JSON.parse(fs.readFileSync(BASELINE_PATH, 'utf8')).counts ?? {};
	for (const [key, count] of Object.entries(actual)) {
		const allowed = baseline[key] ?? 0;
		if (count > allowed) {
			const [kind, rel] = key.split('\t');
			problems.push(
				`[NEW ${kind}] ${rel} (${count} > baseline ${allowed}): ${PATTERNS[kind].guidance}`,
			);
		}
	}
	for (const [key, allowed] of Object.entries(baseline)) {
		const count = actual[key] ?? 0;
		if (count < allowed) {
			const [kind, rel] = key.split('\t');
			problems.push(
				`[STALE ${kind}] ${rel} (${count} < baseline ${allowed}): shrink scripts/guardrails-baseline.json via node scripts/check-code-guardrails.mjs --update-baseline`,
			);
		}
	}

	if (problems.length > 0) {
		for (const line of problems) console.error(line);
		console.error(`check-code-guardrails: ${problems.length} problem(s)`);
		process.exit(1);
	}

	const totals = {};
	for (const [key, count] of Object.entries(actual)) {
		const [kind] = key.split('\t');
		totals[kind] = (totals[kind] ?? 0) + count;
	}
	const summary =
		Object.entries(totals)
			.sort(([a], [b]) => a.localeCompare(b))
			.map(([k, v]) => `${k}=${v}`)
			.join(', ') || '0 findings';
	console.log(`check-code-guardrails: ok (2 boundary rules clean; ${summary})`);
}

main();
