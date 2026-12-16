'use client';

import { useEffect } from 'react';

import { isAdEligibleRoute } from '../ads/ad-routes';

/** Ad pages mounted right now. A client navigation unmounts one page and mounts the next. */
let mountedAdPages = 0;

function hasAdScriptLoaded(): boolean {
	return Boolean(
		window.adsbygoogle ||
		document.querySelector('script[src*="pagead2.googlesyndication.com/pagead/js/adsbygoogle.js"]'),
	);
}

/** A loaded ad script cannot be unloaded: reload the current address without it. */
function leaveAdDocument() {
	if (hasAdScriptLoaded()) window.location.replace(window.location.href);
}

/**
 * Keeps the ad script of an ad page off every page that shows no ads.
 *
 * `AppLink` loads a full document when a link leaves an ad page for an ad-free
 * one. Navigations that bypass it (Back and Forward, a router call, a Korean
 * address that serves the English body) are caught here: when this page
 * unmounts and the next page mounts no `AdPageLifecycle` of its own, the next
 * page is reloaded without the script.
 */
export function AdPageLifecycle() {
	useEffect(() => {
		mountedAdPages += 1;
		document.documentElement.dataset.adScriptActive = '1';

		const onPopState = () => {
			if (!isAdEligibleRoute(window.location.pathname)) leaveAdDocument();
		};

		window.addEventListener('popstate', onPopState);
		return () => {
			mountedAdPages -= 1;
			window.removeEventListener('popstate', onPopState);
			// The next page's effects run in the same commit, after this clean-up.
			window.setTimeout(() => {
				if (mountedAdPages === 0) leaveAdDocument();
			}, 0);
		};
	}, []);

	return null;
}
