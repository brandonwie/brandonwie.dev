'use client';

import type { HistoryCopy } from '@/i18n/history-copy';
import {
	BOARDS,
	compareBoards,
	isComparison,
	isBoard,
	type Board,
	type Comparison,
	type Edition,
} from '../../../../src/lib/wire-archive';
import { EditionStatus, useEdition } from './useEdition';
import { WireSelect } from './WireSelect';

const fixed = (n: number) => n.toFixed(2);
function signed(n: number) {
	const display = Number(n.toFixed(2));
	return (display > 0 ? '+' : '') + fixed(display);
}

function reference(
	editions: Edition[],
	checked: string,
	params: URLSearchParams,
): Comparison | null {
	const board = params.get('board') ?? 'webdev';
	const subset = editions
		.filter((e) => e.board === board)
		.sort((a, b) => b.day.localeCompare(a.day));
	const days = subset.map((e) => e.day);
	const to = params.get('to') ?? days[0];
	const from = params.get('from') ?? days.find((d) => d < to);
	const earlier = subset.find((e) => e.day === from);
	const later = subset.find((e) => e.day === to);
	return earlier && later && earlier.day < later.day
		? { earlier, later, days, checked, stale: false }
		: null;
}

export function ModelChanges({
	saved,
	checked,
	copy,
}: {
	saved: Edition[];
	checked: string;
	copy: HistoryCopy;
}) {
	const fallback = (params: URLSearchParams) => reference(saved, checked, params);
	const initial = fallback(new URLSearchParams());
	if (!initial) throw new Error('Missing reference comparison');
	const { data, state, load, retry } = useEdition(initial, 'models', isComparison, fallback);
	const { earlier, later, days } = data;
	const { rows, exits, retained } = compareBoards(earlier, later);
	const { board } = later;
	const names: Record<Board, string> = {
		webdev: copy.webdev,
		vision: copy.vision,
		text: copy.text,
		search: copy.webSearch,
	};
	const select = (key: string, from?: string, to?: string) => {
		if (!isBoard(key)) return;
		const params = new URLSearchParams({ board: key });
		if (from) params.set('from', from);
		if (to) params.set('to', to);
		void load(params);
	};
	const min = Math.floor(Math.min(...rows.map((r) => r.low)));
	const max = Math.ceil(Math.max(...rows.map((r) => r.high)));
	const scale = (value: number) => ((value - min) / Math.max(1, max - min)) * 100 + '%';
	const [first, second] = rows;
	const overlap = first.low <= second.high && second.low <= first.high;
	return (
		<section className="wire-reader" aria-label={copy.chartLabel}>
			<EditionStatus
				copy={copy}
				state={state}
				checked={data.checked}
				partial={data.stale}
				retry={retry}
			/>
			<div className="wire-controls model-controls" id="compare">
				<label>
					{copy.selectBoard}
					<WireSelect value={board} onChange={(e) => select(e.target.value)}>
						{BOARDS.map((key) => (
							<option key={key} value={key}>
								{names[key]}
							</option>
						))}
					</WireSelect>
				</label>
				<label>
					{copy.previous}
					<WireSelect
						value={earlier.day}
						onChange={(e) => select(board, e.target.value, later.day)}
					>
						{days
							.filter((d) => d < later.day)
							.map((d) => (
								<option key={d}>{d}</option>
							))}
					</WireSelect>
				</label>
				<label>
					{copy.latest}
					<WireSelect
						value={later.day}
						onChange={(e) => select(board, earlier.day, e.target.value)}
					>
						{days
							.filter((d) => d > earlier.day)
							.map((d) => (
								<option key={d}>{d}</option>
							))}
					</WireSelect>
				</label>
			</div>
			<section className="rank-summary" aria-live="polite" aria-atomic="true">
				<h2>
					{names[board]} <span>{board === 'webdev' ? copy.raw : copy.style}</span>
				</h2>
				<dl>
					<div>
						<dt>{copy.inBoth}</dt>
						<dd>{retained} / 15</dd>
					</div>
					<div>
						<dt>{copy.arrived}</dt>
						<dd>{rows.length - retained}</dd>
					</div>
					<div>
						<dt>{copy.lead}</dt>
						<dd>{fixed(first.rating - second.rating)}</dd>
					</div>
				</dl>
				<p>{overlap ? copy.closeScores : copy.separateScores}</p>
			</section>
			<div className="rank-table" role="region" aria-label={copy.chartLabel} tabIndex={0}>
				<table>
					<caption>
						{names[board]} · {earlier.day} → {later.day}
					</caption>
					<thead>
						<tr>
							<th scope="col">{copy.currentRank}</th>
							<th scope="col">{copy.name}</th>
							<th scope="col">{copy.movement}</th>
							<th scope="col">{copy.score}</th>
							<th scope="col">{copy.shift}</th>
							<th scope="col" className="rank-interval">
								{copy.interval}
							</th>
							<th scope="col">{copy.votes}</th>
						</tr>
					</thead>
					<tbody>
						{rows.map((row) => (
							<tr key={row.model}>
								<td>{row.rank}</td>
								<th scope="row">{row.model}</th>
								<td>
									<span className={row.change === null ? 'entered' : ''}>
										{row.change === null ? (
											copy.newEntry
										) : row.change === 0 ? (
											copy.same
										) : (
											<>
												{row.change > 0 ? copy.up : copy.down} {Math.abs(row.change)}{' '}
												<span className="rank-previous">
													({row.previous} → {row.rank})
												</span>
											</>
										)}
									</span>
								</td>
								<td>{fixed(row.rating)}</td>
								<td>{row.ratingChange === null ? '—' : signed(row.ratingChange)}</td>
								<td className="rank-interval">
									<div className="rank-range" aria-hidden="true">
										<span
											style={{
												left: scale(row.low),
												right: 100 - ((row.high - min) / Math.max(1, max - min)) * 100 + '%',
											}}
										/>
										<b style={{ left: scale(row.rating) }} />
									</div>
									{fixed(row.low)} – {fixed(row.high)}
								</td>
								<td>{row.votes.toLocaleString('en-US')}</td>
							</tr>
						))}
					</tbody>
				</table>
			</div>
			<p className="rank-exits">
				{exits.length ? (
					<>
						<strong>{copy.left}</strong> · {exits.map((row) => row.model).join(', ')}
					</>
				) : (
					copy.stable
				)}
			</p>
			<article className="wire-case">
				<h2>{copy.caseTitle}</h2>
				<p>{copy.caseBody}</p>
				<p>{copy.caseLesson}</p>
				<a
					className="text-link"
					href="?board=webdev&from=2026-12-08&to=2026-12-10#compare"
					onClick={(event) => {
						if (
							event.button !== 0 ||
							event.metaKey ||
							event.ctrlKey ||
							event.shiftKey ||
							event.altKey
						)
							return;
						event.preventDefault();
						select('webdev', '2026-12-08', '2026-12-10');
						document.querySelector<HTMLSelectElement>('#compare select')?.focus();
					}}
				>
					{copy.caseAction}
				</a>
			</article>
		</section>
	);
}
