'use client';

import { createContext, useCallback, useContext, useState, type ReactNode } from 'react';

/**
 * `waiting` until the filter has read the address, `shown` while the whole list
 * shows, and `ended` for the rest of the page view once any filter starts.
 */
type IndexAdPhase = 'waiting' | 'shown' | 'ended';

const PhaseContext = createContext<IndexAdPhase>('ended');
const ReportContext = createContext<(filtered: boolean) => void>(() => {});

/**
 * The ad units of the home page list, for one page view.
 *
 * A filter leaves few or no rows, and a served ad must not be hidden. So no
 * unit renders on the server or in hydration, a unit mounts only after
 * `PostFilter` has read an address without a filter, and every unit leaves the
 * DOM when a filter starts and does not come back on this page view.
 */
export function IndexAds({ children }: { children: ReactNode }) {
	const [phase, setPhase] = useState<IndexAdPhase>('waiting');
	const report = useCallback((filtered: boolean) => {
		setPhase((current) => (filtered ? 'ended' : current === 'waiting' ? 'shown' : current));
	}, []);

	return (
		<ReportContext.Provider value={report}>
			<PhaseContext.Provider value={phase}>{children}</PhaseContext.Provider>
		</ReportContext.Provider>
	);
}

/** Tells the list units whether a filter is active. Outside `IndexAds` it does nothing. */
export function useIndexAdReport(): (filtered: boolean) => void {
	return useContext(ReportContext);
}

/** One unit of the list. Outside `IndexAds` it renders nothing. */
export function IndexAdSlot({ children }: { children: ReactNode }) {
	return useContext(PhaseContext) === 'shown' ? <>{children}</> : null;
}
