/**
 * Explicit editorial refresh. A normal blog build never needs the network.
 * Inspect changes to the dated example before publishing the blog.
 */
import { readFile, writeFile, rename } from 'node:fs/promises';
import { BOARDS, sameStory, type Edition, type Story } from '../src/lib/wire-archive';
import { tasks, parseEditions } from '../wire-worker/sources';
import { readSource } from '../wire-worker/read';

const now = Date.now();
const checked = new Date(now).toISOString();
const stories = new Map<string, Story>();
const editions: Edition[] = [];
const archive = JSON.parse(await readFile(process.argv[2], 'utf8'));
if (!/^[0-9a-f]{40}$/.test(archive.revision)) throw new Error('Expected a pinned Arena revision.');
for (const board of BOARDS)
	editions.push(...parseEditions(archive.boards[board], board, now).slice(0, 3));
for (const task of tasks(now, true)) {
	if (task.key.startsWith('arena-')) continue;
	try {
		const result = await task.run(readSource);
		for (const story of result.stories ?? []) {
			const old = stories.get(story.id);
			stories.set(story.id, old ? sameStory(old, story) : story);
		}
		for (const link of result.links ?? []) {
			const story = stories.get(link.id);
			if (story && !story.discussion) story.discussion = link.discussion;
		}
		console.log(
			task.key,
			result.stories?.length ?? result.editions?.length ?? result.links?.length,
		);
	} catch (error) {
		console.warn(task.key, error instanceof Error ? error.message : 'Source unavailable');
	}
}
// Preserve the reproducible December 8–10 example when refreshing the reference data.
const dest = new URL('../src/lib/data/wire-edition.json', import.meta.url);
const existing = await readFile(dest, 'utf8').catch((e: NodeJS.ErrnoException) => {
	if (e.code === 'ENOENT') return null;
	throw e;
});
if (existing) {
	const prior = JSON.parse(existing).editions as Edition[];
	for (const board of prior) {
		if (
			board.board === 'webdev' &&
			['2026-12-08', '2026-12-10'].includes(board.day) &&
			!editions.some((b) => b.board === 'webdev' && b.day === board.day)
		)
			editions.push(board);
	}
}
if (BOARDS.some((board) => editions.filter((e) => e.board === board).length < 2))
	throw new Error('Two complete editions required for each comparison.');
const recent = [...stories.values()].sort(
	(a, b) => b.published.localeCompare(a.published) || a.id.localeCompare(b.id),
);
const month = recent[0]?.published.slice(0, 7);
const available = recent.filter((x) => x.published.startsWith(month));
// Spread the small static selection over the publication dates in this sample.
const featured = available.filter((x) => x.featured);
const picks =
	featured.length <= 12
		? featured
		: Array.from({ length: 12 }, (_, i) => featured[Math.round((i * (featured.length - 1)) / 11)]);
const entries = available
	.filter((x) => x.source !== 'arxiv')
	.slice(0, 14)
	.concat(picks, available.filter((x) => x.source === 'arxiv' && !x.featured).slice(0, 8))
	.sort((a, b) => b.published.localeCompare(a.published) || a.id.localeCompare(b.id));
if (
	entries.length < 10 ||
	!entries.some((x) => x.source === 'arxiv') ||
	!entries.some((x) => x.source !== 'arxiv')
)
	throw new Error('Insufficient coverage to refresh the offline edition.');
const draft = new URL(dest.href + '.tmp');
await writeFile(
	draft,
	JSON.stringify({ checked, revision: archive.revision, entries, editions }) + '\n',
);
await rename(draft, dest);
console.log(
	'Saved',
	checked,
	entries.length,
	'articles and preprints,',
	editions.length,
	'complete boards',
);
