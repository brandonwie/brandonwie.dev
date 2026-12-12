import type { ComponentPropsWithoutRef } from 'react';

/** Preserve the native menu and focus behavior. The decorative chevron ignores pointer events. */
export function WireSelect(props: ComponentPropsWithoutRef<'select'>) {
	return (
		<span className="wire-select">
			<select {...props} />
		</span>
	);
}
