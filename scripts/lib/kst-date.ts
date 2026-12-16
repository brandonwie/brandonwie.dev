/**
 * Calendar date in Korea (YYYY-MM-DD). The UTC date is a day behind it between
 * 00:00 and 08:59 KST. The zone is fixed, so a UTC machine gives the same date.
 */
export function kstDate(now: Date = new Date()): string {
	const parts = new Intl.DateTimeFormat('en-US', {
		timeZone: 'Asia/Seoul',
		year: 'numeric',
		month: '2-digit',
		day: '2-digit',
	}).formatToParts(now);
	const part = (type: string) => parts.find((p) => p.type === type)?.value;
	return `${part('year')}-${part('month')}-${part('day')}`;
}
