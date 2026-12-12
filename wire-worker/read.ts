import { feeds } from './sources';

/** Only the scheduled collector and the offline edition builder read external sources. */
export async function readSource(url: string): Promise<string> {
	const feed = Object.values(feeds).includes(url);
	const controller = new AbortController();
	const timer = setTimeout(
		() => controller.abort(),
		url.startsWith('https://datasets-server.huggingface.co/') ? 45_000 : 12_000,
	);
	try {
		const r = await fetch(url, {
			headers: {
				'User-Agent': 'BrandonWie-AIWire/1.0 (+https://brandonwie.dev/about)',
				Accept:
					feed || url.startsWith('https://export.arxiv.org/')
						? 'application/atom+xml, application/rss+xml, application/xml, text/xml, */*'
						: 'application/json',
			},
			signal: controller.signal,
		});
		if (!r.ok || !r.body) {
			await r.body?.cancel();
			throw new Error('Source HTTP ' + r.status);
		}
		// A few lab feeds include years of article bodies. The newest complete
		// entries fit in the head. A JSON response must always be complete.
		const max = feed ? 512 * 1024 : 1024 * 1024;
		const reader = r.body.getReader();
		const decoder = new TextDecoder();
		let body = '';
		let count = 0;
		for (let step = 0; step < 8192; step++) {
			const part = await reader.read();
			if (part.done) return body + decoder.decode();
			if (count + part.value.byteLength > max) {
				await reader.cancel();
				if (!feed) throw new Error('Source body too large');
				return body + decoder.decode(part.value.subarray(0, max - count));
			}
			count += part.value.byteLength;
			body += decoder.decode(part.value, { stream: true });
		}
		await reader.cancel();
		throw new Error('Too many source fragments');
	} finally {
		clearTimeout(timer);
	}
}
