import {
	isBoard,
	sameStory,
	validDay,
	validMonth,
	type Archive,
	type Board,
	type Comparison,
	type Edition,
	type Story,
} from '../src/lib/wire-archive';
import type { Batch } from './sources';

/** The subset of SQLite-backed Durable Object storage this worker uses. */
export interface Database {
	sql: {
		readonly databaseSize?: number;
		exec<T>(query: string, ...params: string[]): { toArray(): T[] };
	};
	transactionSync<T>(write: () => T): T;
}
type Run = { source: string; attempted: string; success: string | null; failures: number };
type Stored = { body: string };
type History = { entries: number; editions: number; databaseBytes: number | null; runs: Run[] };

export class ArchiveStore {
	private db: Database;
	constructor(db: Database) {
		this.db = db;
		db.sql.exec(`CREATE TABLE IF NOT EXISTS stories (
      id TEXT PRIMARY KEY, month TEXT NOT NULL, published TEXT NOT NULL, body TEXT NOT NULL);
      CREATE INDEX IF NOT EXISTS by_month ON stories(month, published DESC, id);
      CREATE TABLE IF NOT EXISTS months (month TEXT PRIMARY KEY, total INTEGER NOT NULL);
      CREATE TRIGGER IF NOT EXISTS first_item AFTER INSERT ON stories BEGIN
        INSERT INTO months(month,total) VALUES(NEW.month,1)
          ON CONFLICT(month) DO UPDATE SET total=total+1;
      END;
      CREATE TRIGGER IF NOT EXISTS moved_item AFTER UPDATE OF month ON stories WHEN OLD.month != NEW.month BEGIN
        UPDATE months SET total=total-1 WHERE month=OLD.month;
        INSERT INTO months(month,total) VALUES(NEW.month,1)
          ON CONFLICT(month) DO UPDATE SET total=total+1;
      END;
      CREATE TABLE IF NOT EXISTS boards (
        board TEXT NOT NULL, day TEXT NOT NULL, body TEXT NOT NULL, PRIMARY KEY(board,day));
      CREATE TABLE IF NOT EXISTS runs (
        source TEXT PRIMARY KEY, attempted TEXT NOT NULL, success TEXT, failures INTEGER NOT NULL);`);
	}

	runs() {
		return this.db.sql
			.exec<Run>('SELECT source,attempted,success,failures FROM runs ORDER BY source')
			.toArray();
	}

	// One source commits alone. An outage or an interrupted feed can never clear older entries.
	save(source: string, at: string, batch: Batch) {
		const { sql } = this.db;
		this.db.transactionSync(() => {
			for (const story of batch.stories ?? []) {
				const previous = sql
					.exec<Stored>('SELECT body FROM stories WHERE id=?', story.id)
					.toArray()[0];
				const item = previous ? sameStory(JSON.parse(previous.body), story) : story;
				const body = JSON.stringify(item);
				if (body === previous?.body) continue;
				sql.exec(
					`INSERT INTO stories(id,month,published,body) VALUES(?,?,?,?)
          ON CONFLICT(id) DO UPDATE SET month=excluded.month, published=excluded.published, body=excluded.body`,
					item.id,
					item.published.slice(0, 7),
					item.published,
					body,
				);
			}
			for (const { id, discussion } of batch.links ?? []) {
				// No full Hacker News records. The first matching discussion stays attached.
				sql.exec(
					`UPDATE stories SET body=json_set(body,'$.discussion',?)
          WHERE id=? AND json_extract(body,'$.discussion') IS NULL`,
					discussion,
					id,
				);
			}
			for (const edition of batch.editions ?? []) {
				sql.exec(
					`INSERT INTO boards(board,day,body) VALUES(?,?,?)
          ON CONFLICT(board,day) DO UPDATE SET body=excluded.body WHERE body!=excluded.body`,
					edition.board,
					edition.day,
					JSON.stringify(edition),
				);
			}
			sql.exec(
				`INSERT INTO runs(source,attempted,success,failures) VALUES(?,?,?,0)
        ON CONFLICT(source) DO UPDATE SET attempted=excluded.attempted, success=excluded.success, failures=0`,
				source,
				at,
				at,
			);
		});
	}

	fail(source: string, at: string) {
		this.db.sql.exec(
			`INSERT INTO runs(source,attempted,failures) VALUES(?,?,1)
      ON CONFLICT(source) DO UPDATE SET attempted=excluded.attempted, failures=failures+1`,
			source,
			at,
		);
	}

	status(): History {
		const { sql } = this.db;
		const entries = sql
			.exec<{ n: number }>('SELECT COALESCE(SUM(total),0) AS n FROM months')
			.toArray()[0].n;
		const editions = sql.exec<{ n: number }>('SELECT COUNT(*) AS n FROM boards').toArray()[0].n;
		return { entries, editions, databaseBytes: sql.databaseSize ?? null, runs: this.runs() };
	}

	month(requested: string | null): Archive | null {
		const { sql } = this.db;
		const months = sql
			.exec<{ month: string }>('SELECT month FROM months WHERE total>0 ORDER BY month DESC')
			.toArray()
			.map((r) => r.month);
		const month = requested ?? months[0];
		if (!months.includes(month)) return null;
		const entries = sql
			.exec<Stored>('SELECT body FROM stories WHERE month=? ORDER BY published DESC, id', month)
			.toArray()
			.map((row) => JSON.parse(row.body) as Story);
		const sources = this.runs().filter(
			(r) => !r.source.startsWith('arena-') && r.source !== 'harvest',
		);
		const checked = sources
			.map((r) => r.success)
			.filter((s): s is string => s !== null)
			.sort()
			.at(-1);
		if (!checked) return null;
		return {
			months,
			month,
			checked,
			entries,
			failed: sources.filter((r) => r.failures).map((r) => r.source),
		};
	}

	compare(board: Board, from: string | null, to: string | null): Comparison | null {
		const { sql } = this.db;
		const days = sql
			.exec<{ day: string }>('SELECT day FROM boards WHERE board=? ORDER BY day DESC', board)
			.toArray()
			.map((row) => row.day);
		const end = to ?? days[0];
		const start = from ?? days.find((day) => day < end);
		if (!start || !days.includes(end) || !days.includes(start) || start >= end) return null;
		const get = (day: string) =>
			JSON.parse(
				sql.exec<Stored>('SELECT body FROM boards WHERE board=? AND day=?', board, day).toArray()[0]
					.body,
			) as Edition;
		const run = this.runs().find((x) => x.source === 'arena-' + board);
		if (!run?.success) return null;
		return {
			days,
			earlier: get(start),
			later: get(end),
			checked: run.success,
			stale: run.failures > 0,
		};
	}
}

export const ROUTES = ['/api/wire/archive', '/api/wire/models', '/api/wire/status'];
export function json(value: unknown, status = 200) {
	return Response.json(value, {
		status,
		headers: {
			'cache-control': status === 200 ? 'public, max-age=300' : 'no-store',
			'x-robots-tag': 'noindex',
			'x-content-type-options': 'nosniff',
		},
	});
}

export function query(store: ArchiveStore, url: URL): Response {
	const params = url.searchParams;
	const invalid = () => json({ error: 'Invalid archive selection' }, 400);
	const allowed = (keys: string[]) =>
		[...params.keys()].every((k) => keys.includes(k) && params.getAll(k).length === 1);
	if (url.pathname === ROUTES[2]) {
		if (!allowed([])) return invalid();
		const response = json(store.status());
		response.headers.set('cache-control', 'no-store');
		return response;
	}
	if (url.pathname === ROUTES[0]) {
		const month = params.get('month');
		if (!allowed(['month']) || (month !== null && !validMonth(month))) return invalid();
		const result = store.month(month);
		return result ? json(result) : json({ error: 'No edition for this month' }, month ? 404 : 503);
	}
	if (url.pathname === ROUTES[1]) {
		const board = params.get('board') ?? 'text';
		const from = params.get('from'),
			to = params.get('to');
		if (
			!allowed(['board', 'from', 'to']) ||
			!isBoard(board) ||
			(from !== null && !validDay(from)) ||
			(to !== null && !validDay(to)) ||
			(from !== null && to !== null && from >= to)
		)
			return invalid();
		const result = store.compare(board, from, to);
		return result
			? json(result)
			: json({ error: 'No comparable editions' }, from || to ? 404 : 503);
	}
	return json({ error: 'Unknown archive route' }, 404);
}
