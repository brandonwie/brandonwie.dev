'use client';

import { useEffect, useRef, useState } from 'react';

import { slotStatusOf, type SlotStatus } from '../ads/ad-status';
import type { AdSenseSlotVariant } from '@/ads/adsense-config';

type AdsByGoogleQueue = Array<Record<string, unknown>> & { loaded?: boolean };

declare global {
	interface Window {
		adsbygoogle?: AdsByGoogleQueue;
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
 * multiplex (`autorelaxed`) units, keeps the slot in normal layout flow with zero
 * visible chrome while pending so AdSense always measures `availableWidth > 0`
 * (even on slow connections) while ad-blocked readers see no empty frame, reveals
 * the framed container and label once AdSense reports content (`filled`, or
 * `unfill-optimized` for its "Discover more" suggestions), and collapses via
 * `hidden` when `data-ad-status="unfilled"` is reported.
 *
 * Pages place units through `PageAdUnit` (`@/ads/PageAds`), which supplies the
 * client, slot, key and label.
 */
export function AdSenseUnit({ variant, client, slot, slotkey, label }: AdSenseUnitProps) {
	const insRef = useRef<HTMLModElement>(null);
	const [tracked, setTracked] = useState<{ key: string; status: SlotStatus }>({
		key: slotkey,
		status: 'pending',
	});
	const status: SlotStatus = tracked.key === slotkey ? tracked.status : 'pending';

	useEffect(() => {
		const ins = insRef.current;
		if (!ins) return;

		const syncStatus = () => {
			const next = slotStatusOf(ins.getAttribute('data-ad-status'));
			if (next) setTracked({ key: slotkey, status: next });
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
					// "true" widens the ad past its <ins> to the screen edges on phones,
					// beyond the slot that clips it. Even without the attribute the ad may
					// widen; "false" keeps it inside the measured width:
					// https://support.google.com/adsense/answer/9183460
					'data-full-width-responsive': 'false',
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

	const isUnfilled = status === 'unfilled';

	return (
		<div
			className={`ad-slot ad-slot--${variant}`}
			data-ad-unit={variant}
			data-ad-key={slotkey}
			data-ad-state={status}
			data-pagefind-ignore
			data-print-hide
			hidden={isUnfilled || undefined}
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
