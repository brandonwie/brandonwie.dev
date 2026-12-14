'use client';

import { useEffect, useRef, useState } from 'react';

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

type SlotStatus = 'pending' | 'filled' | 'unfilled';

/** Collapse pending slots cleanly if the ad script is blocked and never loads. */
const BLOCKED_SCRIPT_TIMEOUT_MS = 5000;

/**
 * Track initialized `<ins>` DOM elements in-memory so React StrictMode double-effects
 * never call `adsbygoogle.push({})` twice on the same element (avoiding `TagError`).
 */
const pushedSlots = new WeakSet<HTMLElement>();

/**
 * Client-side Google AdSense manual unit.
 *
 * Renders exact AdSense markup for display (`auto`), in-article (`fluid`), and
 * multiplex (`autorelaxed`) units, keeps the slot in normal layout flow while
 * pending so AdSense measures `availableWidth > 0`, reveals the framed container
 * and label only once `data-ad-status="filled"` is reported, and collapses cleanly
 * when unfilled or when the ad script is blocked.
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
			const adStatus = ins.getAttribute('data-ad-status');
			if (adStatus === 'filled' || adStatus === 'unfilled') {
				setTracked({ key: slotkey, status: adStatus });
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

		const blockedTimer = window.setTimeout(() => {
			if (!ins.getAttribute('data-ad-status') && !window.adsbygoogle?.loaded) {
				setTracked({ key: slotkey, status: 'unfilled' });
			}
		}, BLOCKED_SCRIPT_TIMEOUT_MS);

		return () => {
			window.clearTimeout(blockedTimer);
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

	const isUnfilled = status === 'unfilled';

	return (
		<div
			className={`ad-slot ad-slot--${variant}`}
			data-ad-unit={variant}
			data-ad-state={status}
			data-pagefind-ignore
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
