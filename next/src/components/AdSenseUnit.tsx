'use client';

import { useEffect, useRef, useState } from 'react';

import type { AdSenseSlotVariant } from '@/ads/adsense-config';

declare global {
	interface Window {
		adsbygoogle?: Array<Record<string, unknown>>;
	}
}

export interface AdSenseUnitProps {
	variant: AdSenseSlotVariant;
	client: string;
	slot: string;
	slotkey: string;
	label: string;
}

/**
 * Track initialized `<ins>` DOM elements in-memory so React StrictMode double-effects
 * never call `adsbygoogle.push({})` twice on the same element (avoiding `TagError`).
 */
const pushedSlots = new WeakSet<HTMLElement>();

/**
 * Client-side Google AdSense manual unit.
 *
 * Renders exact AdSense markup for display (`auto`), in-article (`fluid`), and
 * multiplex (`autorelaxed`) units, initializes each slot idempotently across
 * StrictMode and App Router client transitions, and collapses cleanly when
 * AdSense marks the slot `data-ad-status="unfilled"`.
 */
export function AdSenseUnit({ variant, client, slot, slotkey, label }: AdSenseUnitProps) {
	const insRef = useRef<HTMLModElement>(null);
	const [unfilledKey, setUnfilledKey] = useState<string | null>(null);
	const unfilled = unfilledKey === slotkey;

	useEffect(() => {
		const ins = insRef.current;
		if (!ins) return;

		const syncStatus = () => {
			if (ins.getAttribute('data-ad-status') === 'unfilled') {
				setUnfilledKey(slotkey);
			}
		};

		syncStatus();
		const observer = new MutationObserver(syncStatus);
		observer.observe(ins, { attributes: true, attributeFilter: ['data-ad-status'] });

		if (!pushedSlots.has(ins) && !ins.dataset.adsbygoogleStatus && !ins.dataset.adStatus) {
			pushedSlots.add(ins);
			try {
				const queue = (window.adsbygoogle = window.adsbygoogle || []);
				queue.push({});
			} catch {
				// Ignore AdSense runtime errors (e.g., blocked script or race) to protect reading UX.
			}
		}

		return () => {
			observer.disconnect();
		};
	}, [slotkey]);

	const insProps =
		variant === 'display'
			? {
					style: { display: 'block' } as const,
					'data-ad-format': 'auto',
					'data-full-width-responsive': 'true',
				}
			: variant === 'in-article'
				? {
						style: { display: 'block', textAlign: 'center' } as const,
						'data-ad-layout': 'in-article',
						'data-ad-format': 'fluid',
					}
				: {
						style: { display: 'block' } as const,
						'data-ad-format': 'autorelaxed',
					};

	return (
		<div
			className={`ad-slot ad-slot--${variant}`}
			data-ad-unit={variant}
			data-ad-state={unfilled ? 'unfilled' : undefined}
			data-pagefind-ignore
			hidden={unfilled || undefined}
		>
			<p className="ad-slot__label eyebrow">{label}</p>
			<div className="ad-slot__body">
				<ins
					key={slotkey}
					ref={insRef}
					className="adsbygoogle"
					data-ad-client={client}
					data-ad-slot={slot}
					{...insProps}
				/>
			</div>
		</div>
	);
}
