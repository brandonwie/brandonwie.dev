'use client';

import { useState } from 'react';
import type { HistoryCopy } from '@/i18n/history-copy';
import { LABS, isArchive, type Archive, type Story } from '../../../../src/lib/wire-archive';
import { EditionStatus, useEdition } from './useEdition';
import { WireSelect } from './WireSelect';

const PAGE_SIZE = 24;
const fold = (text: string) => text.normalize('NFC').toLowerCase();
const publisher = (entry: Story) => (entry.source === 'arxiv' ? 'arXiv' : LABS[entry.source]);

// A Daily Papers timestamp is rounded to a UTC date. Compare calendar dates only.
const laterPick = (entry: Story) =>
	Boolean(
		entry.featured &&
		Date.parse(entry.featured) - Date.parse(entry.published.slice(0, 10)) >= 3 * 86_400_000,
	);

export function ArchiveBrowser({ initial, copy }: { initial: Archive; copy: HistoryCopy }) {
	const { data, state, load, retry } = useEdition(initial, 'archive', isArchive, (params) =>
		!params.get('month') || params.get('month') === initial.month ? initial : null,
	);
	const [search, setSearch] = useState('');
	const [source, setSource] = useState('all');
	const [day, setDay] = useState('');
	const [limit, setLimit] = useState(PAGE_SIZE);
	const query = fold(search.trim());
	const featured = data.entries.filter((entry) => entry.featured);
	const later = featured.filter(laterPick).length;
	const base = data.entries.filter((entry) => {
		if (source === 'labs' && entry.source === 'arxiv') return false;
		if (source === 'papers' && entry.source !== 'arxiv') return false;
		if (source === 'featured' && !entry.featured) return false;
		if (source === 'late' && !laterPick(entry)) return false;
		if (source === 'discussed' && !entry.discussion) return false;
		if (Object.hasOwn(LABS, source) && entry.source !== source) return false;
		return !query || fold(entry.title + ' ' + publisher(entry) + ' ' + entry.url).includes(query);
	});
	const counts = new Map<string, number>();
	for (const entry of base) {
		const key = entry.published.slice(0, 10);
		counts.set(key, (counts.get(key) ?? 0) + 1);
	}
	const max = Math.max(1, ...counts.values());
	const filtered = day ? base.filter((x) => x.published.startsWith(day)) : base;
	// Show every item behind the saved edition's tally even without JavaScript.
	const visibleLimit = data === initial ? filtered.length : limit;
	const byDate = new Map<string, Story[]>();
	for (const entry of filtered.slice(0, visibleLimit)) {
		const key = entry.published.slice(0, 10);
		if (!byDate.has(key)) byDate.set(key, []);
		byDate.get(key)!.push(entry);
	}
	const numDays = new Date(Date.parse(data.month + '-01') + 32 * 86400000);
	numDays.setUTCDate(0);
	const days = Array.from(
		{ length: numDays.getUTCDate() },
		(_, i) => data.month + '-' + String(i + 1).padStart(2, '0'),
	);
	const resetDay = () => {
		setDay('');
		setLimit(PAGE_SIZE);
	};
	const chooseDay = (date: string) => {
		setDay(date);
		setLimit(PAGE_SIZE);
	};
	const chooseMonth = (month: string) => {
		resetDay();
		void load(new URLSearchParams({ month }));
	};
	const activeMonth = data.months.indexOf(data.month);
	return (
		<section className="wire-reader" aria-label={copy.archiveTitle}>
			<EditionStatus
				copy={copy}
				state={state}
				checked={data.checked}
				partial={!!data.failed.length}
				retry={retry}
			/>
			<div className="wire-controls">
				<label>
					{copy.month}
					<WireSelect value={data.month} onChange={(e) => chooseMonth(e.target.value)}>
						{data.months.map((month) => (
							<option key={month}>{month}</option>
						))}
					</WireSelect>
				</label>
				<label>
					{copy.filter}
					<WireSelect
						value={source}
						onChange={(e) => {
							setSource(e.target.value);
							resetDay();
						}}
					>
						<option value="all">{copy.all}</option>
						<option value="labs">{copy.labs}</option>
						<option value="papers">{copy.papers}</option>
						<option value="featured">{copy.featured}</option>
						<option value="late">{copy.late}</option>
						<option value="discussed">{copy.discussed}</option>
						<optgroup label={copy.labs}>
							{Object.entries(LABS).map(([key, name]) => (
								<option value={key} key={key}>
									{name}
								</option>
							))}
						</optgroup>
					</WireSelect>
				</label>
				<label>
					{copy.search}
					<input
						type="search"
						value={search}
						maxLength={150}
						autoComplete="off"
						placeholder={copy.searchHelp}
						onChange={(e) => {
							setSearch(e.target.value);
							resetDay();
						}}
					/>
				</label>
			</div>
			<div className="wire-dates">
				<div className="archive-month">
					<button
						type="button"
						disabled={activeMonth >= data.months.length - 1}
						onClick={() => chooseMonth(data.months[activeMonth + 1])}
						aria-label={copy.lastMonth}
					>
						←
					</button>
					<span>{data.month}</span>
					<button
						type="button"
						disabled={activeMonth <= 0}
						onClick={() => chooseMonth(data.months[activeMonth - 1])}
						aria-label={copy.nextMonth}
					>
						→
					</button>
					<label>
						{copy.day}
						<WireSelect value={day} onChange={(e) => chooseDay(e.target.value)}>
							<option value="">{copy.anyDay}</option>
							{days
								.filter((d) => counts.has(d))
								.map((date) => (
									<option key={date} value={date}>
										{date} ({counts.get(date)})
									</option>
								))}
						</WireSelect>
					</label>
				</div>
				<div className="archive-bars" role="group" aria-label={copy.day}>
					{days.map((date, i) => {
						const total = counts.get(date) ?? 0;
						const label = date + ' · ' + total;
						return (
							<button
								type="button"
								key={date}
								aria-label={label}
								title={label}
								disabled={!total}
								aria-pressed={date === day}
								onClick={() => chooseDay(date === day ? '' : date)}
							>
								<span
									className="archive-bar"
									style={{ height: total ? 8 + (52 * total) / max + 'px' : '2px' }}
								/>
								<span>{i + 1}</span>
							</button>
						);
					})}
				</div>
				<p>{copy.daysHint}</p>
			</div>
			{featured.length > 0 && (
				<details className="archive-insight">
					<summary>
						{copy.discovery
							.replace('{later}', String(later))
							.replace('{total}', String(featured.length))}
					</summary>
					<p>{copy.discoveryMethod}</p>
					{later > 0 && (
						<button
							type="button"
							onClick={() => {
								setSearch('');
								setSource('late');
								resetDay();
							}}
						>
							{copy.late}
						</button>
					)}
				</details>
			)}
			<div className="archive-tally">
				<p role="status" aria-live="polite">
					{copy.results} <strong>{filtered.length}</strong>
				</p>
				{Boolean(day || search || source !== 'all') && (
					<button
						type="button"
						onClick={() => {
							setSource('all');
							setSearch('');
							resetDay();
						}}
					>
						{copy.clear}
					</button>
				)}
			</div>
			{!filtered.length && <p>{copy.none}</p>}
			{[...byDate].map(([date, items]) => (
				<section className="archive-day" key={date}>
					<h2>
						<time dateTime={date}>{date}</time>
					</h2>
					<ul>
						{items.map((item) => (
							<li key={item.id}>
								<div className="archive-meta">
									<span>{publisher(item)}</span>
									{item.featured && (
										<a
											className="text-link"
											href={'https://huggingface.co/papers/' + item.id.slice(6)}
										>
											{copy.featured} <time dateTime={item.featured}>{item.featured}</time>
										</a>
									)}
									{item.discussion && (
										<a
											className="text-link"
											href={'https://news.ycombinator.com/item?id=' + item.discussion}
										>
											{copy.discuss}
										</a>
									)}
								</div>
								<a className="archive-title" href={item.url}>
									{item.title}
								</a>
							</li>
						))}
					</ul>
				</section>
			))}
			{filtered.length > visibleLimit && (
				<button className="more-stories" type="button" onClick={() => setLimit(limit + PAGE_SIZE)}>
					{copy.more} ({limit} / {filtered.length})
				</button>
			)}
		</section>
	);
}
