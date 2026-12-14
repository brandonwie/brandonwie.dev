'use client';

import { useEffect, useState } from 'react';

interface GoogleFundingChoices {
	callbackQueue?: Array<() => void>;
	showRevocationMessage?: () => void;
}

declare global {
	interface Window {
		googlefc?: GoogleFundingChoices;
	}
}

/**
 * Displays a Google CMP consent-revocation button on the privacy page when
 * Google's TCF consent manager (`window.googlefc`) is already active in the tab
 * (for example after visiting an article page from the EEA, UK, or Switzerland).
 *
 * Intentionally does NOT load any ad or consent script on the privacy route.
 */
export function ConsentSettingsControl({ label }: { label: string }) {
	const [available, setAvailable] = useState(false);

	useEffect(() => {
		const fc = window.googlefc;
		if (fc && typeof fc.showRevocationMessage === 'function') {
			setAvailable(true);
		}
	}, []);

	if (!available) return null;

	const openConsentSettings = () => {
		const fc = window.googlefc;
		if (!fc || typeof fc.showRevocationMessage !== 'function') return;
		if (Array.isArray(fc.callbackQueue)) {
			fc.callbackQueue.push(fc.showRevocationMessage);
		} else {
			fc.showRevocationMessage();
		}
	};

	return (
		<p>
			<button type="button" className="button" onClick={openConsentSettings}>
				{label}
			</button>
		</p>
	);
}
