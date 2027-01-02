/** What a slot shows: nothing yet, the framed ad, or nothing at all. */
export type SlotStatus = 'pending' | 'filled' | 'unfilled';

/**
 * The slot state for the `data-ad-status` that AdSense writes on an `<ins>`
 * (https://support.google.com/adsense/answer/10762946), or null while AdSense
 * has written none.
 *
 * `unfill-optimized` means AdSense had no ad and put its own suggestions
 * ("Discover more") in the unit, so the unit holds content and shows as filled.
 * Only `unfilled` is empty. A value this code does not know shows as filled
 * too, so that content AdSense served always gets the frame and the label.
 */
export function slotStatusOf(adStatus: string | null): Exclude<SlotStatus, 'pending'> | null {
	if (!adStatus) return null;
	return adStatus === 'unfilled' ? 'unfilled' : 'filled';
}
