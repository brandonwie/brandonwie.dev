import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import data from '../src/lib/data/wire-edition.json';
import {
	compareBoards,
	isArchive,
	isComparison,
	isEdition,
	sameStory,
	type Story,
} from '../src/lib/wire-archive';
import { ArchiveStore, query, type Database } from './store';
import worker, { collect } from './index';
import {
	articleKey,
	parseArxiv,
	parseDaily,
	parseDiscussions,
	parseEditions,
	parseLab,
	tasks,
	boardUrl,
	feeds,
} from './sources';

function database() {
	const db = new DatabaseSync(':memory:');
	const storage: Database = {
		sql: {
			exec<T>(sql: string, ...params: string[]) {
				if (sql.startsWith('CREATE TABLE')) {
					db.exec(sql);
					return { toArray: () => [] };
				}
				const rows = db.prepare(sql).all(...params) as T[];
				return { toArray: () => rows };
			},
		},
		transactionSync<T>(fn: () => T) {
			db.exec('BEGIN');
			try {
				const value = fn();
				db.exec('COMMIT');
				return value;
			} catch (error) {
				db.exec('ROLLBACK');
				throw error;
			}
		},
	};
	return { db, storage, store: new ArchiveStore(storage) };
}

const now = Date.parse('2026-12-12T14:00:00Z');
const checked = new Date(now).toISOString();
const yesterday = '2026-12-11T09:05:00.000Z';
const story: Story = {
	id: 'paper:2612.12345',
	source: 'arxiv',
	title: 'A preprint',
	url: 'https://arxiv.org/abs/2612.12345',
	published: yesterday,
};
const lab: Story = {
	id: 'https://ollama.com/blog/new',
	source: 'ollama',
	url: 'https://ollama.com/blog/new',
	title: 'A release',
	published: '2026-11-29T04:02:01.000Z',
};
const end = (path: string) => new URL('https://brandonwie.dev/api/wire/' + path);
const entries = data.editions.filter(isEdition);

test('saved selection has two comparable releases per category and the published worked example', () => {
	assert.equal(entries.length, data.editions.length);
	const month = data.entries[0].published.slice(0, 7);
	assert.ok(
		isArchive({ entries: data.entries, month, months: [month], checked: data.checked, failed: [] }),
	);
	for (const board of ['webdev', 'search', 'vision', 'text'])
		assert.ok(entries.filter((e) => e.board === board).length >= 2);
	const [first, last] = ['2026-12-08', '2026-12-10'].map((d) =>
		entries.find((e) => e.board === 'webdev' && e.day === d)!,
	);
	const diff = compareBoards(first, last);
	assert.deepEqual(
		diff.rows.slice(0, 2).map((x) => x.change),
		[1, -1],
	);
	assert.equal((diff.rows[0].rating - diff.rows[1].rating).toFixed(2), '1.87');
	assert.equal(diff.retained, 14);
	assert.equal(diff.exits.length, 1);
	assert.equal(diff.rows.filter((x) => x.change === null).length, 1);
	assert.throws(() => compareBoards(first, first));
	assert.throws(() => compareBoards(last, first));
	assert.throws(() => compareBoards(first, { ...last, board: 'search' }));
});

test('canonical identities remove versions and campaign tags without coalescing independent articles', () => {
	assert.equal(articleKey('https://arxiv.org/pdf/2612.12345v2.pdf#page=4'), story.id);
	assert.equal(articleKey('https://huggingface.co/papers/2612.12345'), story.id);
	assert.equal(articleKey('https://ollama.com/blog/new/?utm_medium=x#link'), lab.id);
	assert.notEqual(articleKey('https://ollama.com/blog/new?id=3'), lab.id);
	assert.equal(articleKey('file:///temp'), null);
	assert.equal(articleKey('https://person@example.org/x'), null);
});
test('feed ingestion keeps public metadata, decodes Atom and RSS and excludes foreign destinations', () => {
	const xml =
		'<rss><item><title>A &amp; B</title><link>https://ollama.com/blog/a</link><pubDate>' +
		yesterday +
		'</pubDate><description>EXCERPT</description></item><item><title>Not from here</title><link>https://example.com/blog/a</link><pubDate>' +
		yesterday +
		'</pubDate></item></rss>';
	const list = parseLab(xml, 'ollama', now);
	assert.equal(list.length, 1);
	assert.equal(list[0].title, 'A & B');
	assert.ok(!JSON.stringify(list).includes('EXCERPT'));
	assert.throws(() => parseLab('no feed', 'ollama', now));
	const feed =
		'<feed><entry><id>http://arxiv.org/abs/2612.12345v3</id><title>A preprint</title><published>' +
		yesterday +
		'</published><updated>' +
		checked +
		'</updated><summary>Not retained</summary></entry></feed>';
	assert.deepEqual(parseArxiv(feed, now), [story]);
	assert.throws(() => parseArxiv('<feed/>', now));
});
test('Daily Papers is a discovery date, not a second publication', () => {
	const [pick] = parseDaily(
		[
			{
				paper: { id: '2612.12345', title: 'Featured', submittedOnDailyAt: checked },
				publishedAt: yesterday,
			},
		],
		now,
	);
	assert.equal(pick.id, story.id);
	assert.equal(pick.featured, '2026-12-12');
	assert.deepEqual(sameStory(story, pick), { ...story, featured: '2026-12-12' });
	assert.deepEqual(sameStory(pick, story), { ...story, featured: '2026-12-12' });
	assert.deepEqual(parseDaily([], now), []);
	assert.throws(() => parseDaily([{ paper: { id: 'invalid' } }], now));
	assert.deepEqual(
		parseDiscussions({
			hits: [
				{
					objectID: '8701',
					url: 'https://arxiv.org/abs/2612.12345v2',
					title: 'Do not copy',
					author: 'Nobody',
				},
			],
		}),
		[{ id: story.id, discussion: '8701' }],
	);
});

test('cannot compare partial, mistyped or duplicate ranking rows', () => {
	const sample = entries[0];
	const rows = sample.rows.map((row) => ({
		row: {
			model_name: row.model,
			category: 'overall',
			rank: row.rank,
			rating: row.rating,
			rating_lower: row.low,
			rating_upper: row.high,
			vote_count: row.votes,
			leaderboard_publish_date: sample.day,
		},
	}));
	assert.deepEqual(parseEditions({ rows: [...rows].reverse() }, sample.board, now), [sample]);
	assert.throws(() => parseEditions({ rows: rows.slice(0, 14) }, sample.board, now));
	assert.throws(() => parseEditions({ rows: [...rows.slice(0, 14), rows[0]] }, sample.board, now));
	assert.throws(() =>
		parseEditions(
			{ rows: rows.map((item) => ({ row: { ...item.row, rating_lower: 50000 } })) },
			sample.board,
			now,
		),
	);
	assert.throws(() =>
		parseEditions(
			{
				rows: rows.map((item) => ({
					row: { ...item.row, leaderboard_publish_date: '2026-02-30' },
				})),
			},
			sample.board,
			now,
		),
	);
});

test('archive survives object reconstruction, updates in place and keeps old months through a failure', () => {
	const { db, storage, store } = database();
	store.save('arxiv', checked, { stories: [story, lab] });
	store.save('daily-0', checked, { stories: [{ ...story, featured: '2026-12-12' }] });
	store.save('arxiv', checked, { stories: [story] });
	store.save('hn', checked, { links: [{ id: story.id, discussion: '42' }] });
	store.fail('arxiv', checked);
	const reopened = new ArchiveStore(storage);
	assert.equal(reopened.status().entries, 2);
	const december = reopened.month(null)!;
	assert.ok(isArchive(december));
	assert.deepEqual(december.months, ['2026-12', '2026-11']);
	assert.deepEqual(december.entries, [{ ...story, featured: '2026-12-12', discussion: '42' }]);
	assert.deepEqual(december.failed, ['arxiv']);
	assert.deepEqual(reopened.month('2026-11')?.entries, [lab]);
	reopened.save('arxiv', checked, {
		stories: [{ ...story, published: lab.published, title: 'Corrected' }],
	});
	assert.deepEqual(reopened.month(null)?.months, ['2026-11']);
	assert.equal(reopened.month(null)?.entries.length, 2);
	assert.equal(reopened.status().entries, 2);
	assert.equal(reopened.month('2026-12'), null);
	db.close();
});

test('an unavailable source or an invalid record never partially overwrites its saved batch', () => {
	const { db, store } = database();
	store.save('fixture', yesterday, { stories: [story] });
	assert.throws(() =>
		store.save('fixture', checked, {
			stories: [lab, { ...story, published: undefined as unknown as string }],
		}),
	);
	assert.equal(store.status().entries, 1);
	assert.equal(store.runs()[0].success, yesterday);
	store.fail('fixture', checked);
	assert.equal(store.runs()[0].success, yesterday);
	assert.equal(store.runs()[0].failures, 1);
	db.close();
});

test('public routes support only valid selections, are noindex and never start collection', async () => {
	const { store, db } = database();
	assert.equal(query(store, end('archive')).status, 503);
	store.save('arena-text', checked, { stories: [story], editions: entries });
	assert.equal(query(store, end('archive?month=2026-10')).status, 404);
	for (const bad of [
		'archive?month=2026-13',
		'archive?month=2026-10&month=2026-11',
		'archive?q=ignored',
		'models?from=2026-02-29',
		'models?board=invalid',
		'models?to=2026-01-10&from=2026-02-01',
	]) {
		assert.equal(query(store, end(bad)).status, 400, bad);
	}
	const result = query(store, end('models?board=text'));
	assert.equal(result.headers.get('x-robots-tag'), 'noindex');
	assert.ok(isComparison(await result.json()));
	assert.equal(query(store, end('status')).headers.get('cache-control'), 'no-store');
	const env = {
		ARCHIVE: {
			getByName() {
				throw new Error('Unexpected method forwarded');
			},
		},
	};
	assert.equal(
		(await worker.fetch(new Request(end('archive'), { method: 'POST' }), env)).status,
		405,
	);
	assert.equal((await worker.fetch(new Request(end('collect')), env)).status, 404);
	db.close();
});

test('one slow or failed upstream does not replace another source and duplicate events fetch nothing', async () => {
	const { store, db } = database();
	const failOnce = feeds.ollama;
	const calls: string[] = [];
	const read = async (url: string) => {
		calls.push(url);
		if (url === failOnce) throw new Error('offline');
		if (url.includes('arxiv.org/'))
			return (
				'<entry><title>Example</title><id>https://arxiv.org/abs/2612.12345</id><published>' +
				yesterday +
				'</published></entry>'
			);
		if (url.includes('hn.algolia.com')) return '{"hits":[]}';
		if (url.includes('/daily_papers')) return '[]';
		if (url.includes('datasets-server.')) {
			const edition = entries.find((e) => boardUrl(e.board) === url)!;
			return JSON.stringify({
				rows: edition.rows.map((r) => ({
					row: {
						model_name: r.model,
						category: 'overall',
						rank: r.rank,
						rating: r.rating,
						rating_lower: r.low,
						rating_upper: r.high,
						vote_count: r.votes,
						leaderboard_publish_date: edition.day,
					},
				})),
			});
		}
		return (
			'<item><title>Title</title><link>' +
			url +
			'</link><pubDate>' +
			yesterday +
			'</pubDate></item>'
		);
	};
	const failed = await collect(store, now, read);
	assert.deepEqual(failed, ['ollama']);
	const first = store.status();
	assert.ok(first.entries > data.entries.length);
	assert.equal(first.editions, entries.length);
	assert.equal(calls.length, tasks(now, true).length);
	const count = calls.length;
	await collect(store, now, read);
	await collect(store, now - 3600000, read);
	assert.equal(calls.length, count);
	assert.deepEqual(store.status(), first);
	db.close();
});
