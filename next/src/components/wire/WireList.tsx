'use client';

import { memo } from 'react';

import type { WireCopy } from '@/i18n/copy';
import type { SourceId, WireItem } from '@/wire/types';

export interface WireRow {
	readonly item: WireItem;
	/** 1 to 6: the title's weight step, from the heat rank. */
	readonly weight: number;
	/** 0 to 3: how far the title has faded toward the secondary colour. */
	readonly age: number;
	readonly echo: SourceId | null;
	readonly clock: string;
}

export interface WireGroup {
	readonly key: string;
	readonly label: string;
	readonly rows: readonly WireRow[];
}

/** A counted phrase for `count`, in its singular form for exactly one. */
export function counted(forms: { one: string; other: string }, count: number): string {
	return (count === 1 ? forms.one : forms.other).replace('{count}', String(count));
}

/** The DOM id of a story's link, so a mark on the spiral can focus its row. */
export function rowDomId(id: string): string {
	return `wire-${id.replace(/[^a-zA-Z0-9]+/g, '-')}`;
}

const Row = memo(function Row({
	row,
	active,
	copy,
	onActive,
}: {
	row: WireRow;
	active: boolean;
	copy: WireCopy;
	onActive: (id: string | null) => void;
}) {
	const { item } = row;
	const heat = counted(copy.heat[item.source], item.heat);

	// Adjacent text expressions are joined into one string because React's
	// server renderer separates sibling text nodes with `<!-- -->` comments.
	return (
		<li
			className="wire__item"
			data-active={active ? '' : undefined}
			onPointerEnter={() => onActive(item.id)}
			onPointerLeave={() => onActive(null)}
		>
			<time dateTime={new Date(item.time).toISOString()}>{row.clock}</time>
			<a
				id={rowDomId(item.id)}
				className="wire__title"
				href={item.url}
				target="_blank"
				rel="noopener noreferrer"
				data-row
				data-weight={row.weight}
				data-age={row.age}
				onFocus={() => onActive(item.id)}
				onBlur={() => onActive(null)}
			>
				{item.title}
				<span className="sr-only">{` (${copy.newTab})`}</span>
			</a>
			<p className="wire__meta">
				<span className="wire__source">{copy.source[item.source]}</span>
				{item.discussUrl && item.discussUrl !== item.url ? (
					<a href={item.discussUrl} target="_blank" rel="noopener noreferrer">
						{heat}
					</a>
				) : (
					<span>{heat}</span>
				)}
				{item.byline ? <span>{item.byline}</span> : null}
				{row.echo ? <span>{copy.echo.replace('{source}', copy.source[row.echo])}</span> : null}
			</p>
		</li>
	);
});

/**
 * The stories as links, grouped by local day, newest first. Rows never move
 * under the reader: a story that arrives later waits behind the "new" button.
 */
export const WireList = memo(function WireList({
	groups,
	activeId,
	copy,
	onActive,
}: {
	groups: readonly WireGroup[];
	activeId: string | null;
	copy: WireCopy;
	onActive: (id: string | null) => void;
}) {
	return (
		<div className="wire__list">
			{groups.map((group) => (
				<section className="wire__day" key={group.key}>
					<h2 className="eyebrow">{group.label}</h2>
					<ol>
						{group.rows.map((row) => (
							<Row
								key={row.item.id}
								row={row}
								active={row.item.id === activeId}
								copy={copy}
								onActive={onActive}
							/>
						))}
					</ol>
				</section>
			))}
		</div>
	);
});
