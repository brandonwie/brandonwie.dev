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
 * unmounts for another address and the page there mounts no `AdPageLifecycle`
 * of its own, that page is reloaded without the script.
 */
export function AdPageLifecycle() {
	useEffect(() => {
		const page = window.location.pathname;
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
			// An error boundary also unmounts the page, at the same address: a reload
			// there would repeat the error and request ads again without end.
			window.setTimeout(() => {
				if (mountedAdPages === 0 && window.location.pathname !== page) leaveAdDocument();
			}, 0);
		};
	}, []);

	return null;
}
