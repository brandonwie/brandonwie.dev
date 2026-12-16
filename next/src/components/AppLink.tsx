'use client';

import Link, { type LinkProps } from 'next/link';
import { type AnchorHTMLAttributes, type MouseEvent, type ReactNode, useState } from 'react';

import { shouldUseFullNavigation } from '@/ads/ad-routes';

export type AppLinkProps = Omit<AnchorHTMLAttributes<HTMLAnchorElement>, keyof LinkProps> &
	LinkProps & {
		children: ReactNode;
	};

/**
 * AppLink — intra-locale client navigation link with hover-triggered prefetching.
 *
 * Matches SvelteKit's `data-sveltekit-preload-data="hover"` contract:
 * - When unhovered, `prefetch={false}` disables speculative viewport prefetching,
 *   preventing link-flooding on routes with many links (e.g. the home post index).
 * - On `onMouseEnter` or `onFocus`, `prefetch={null}` restores Next.js smart prefetch
 *   for the hovered/focused target ahead of the click.
 * - When the ad script is loaded and the link leaves an ad page for an ad-free one,
 *   loads a full document so the script cannot persist onto the ad-free page.
 */
export function AppLink({
	href,
	children,
	prefetch,
	onMouseEnter,
	onFocus,
	onClick,
	target,
	...props
}: AppLinkProps) {
	const [active, setActive] = useState(false);

	const handleClick = (event: MouseEvent<HTMLAnchorElement>) => {
		onClick?.(event);
		if (
			event.defaultPrevented ||
			event.button !== 0 ||
			event.metaKey ||
			event.ctrlKey ||
			event.shiftKey ||
			event.altKey ||
			(target && target !== '_self')
		) {
			return;
		}
		const targetHref = event.currentTarget.getAttribute('href');
		if (
			targetHref &&
			document.documentElement.dataset.adScriptActive === '1' &&
			shouldUseFullNavigation(
				window.location.pathname,
				targetHref,
				event.currentTarget.getAttribute('lang'),
			)
		) {
			event.preventDefault();
			window.location.assign(targetHref);
		}
	};

	return (
		<Link
			href={href}
			target={target}
			prefetch={prefetch ?? (active ? null : false)}
			onMouseEnter={(e) => {
				setActive(true);
				onMouseEnter?.(e);
			}}
			onFocus={(e) => {
				setActive(true);
				onFocus?.(e);
			}}
			onClick={handleClick}
			{...props}
		>
			{children}
		</Link>
	);
}

export default AppLink;
