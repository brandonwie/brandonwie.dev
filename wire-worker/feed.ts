// Feed parsing adapted from the original AI desk. Retain only title, time and source URL.
const NAMED: Record<string, string> = {
	amp: '&',
	lt: '<',
	gt: '>',
	quot: '"',
	apos: "'",
	nbsp: ' ',
	ndash: '–',
	mdash: '—',
	hellip: '…',
	lsquo: '‘',
	rsquo: '’',
	ldquo: '“',
	rdquo: '”',
};

const isScalar = (code: number): boolean =>
	code > 0 && code <= 0x10ffff && (code < 0xd800 || code > 0xdfff);

/** Decodes numeric entities and the named ones above. Any other entity stays as written. */
export function decodeEntities(text: string): string {
	return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, body: string) => {
		if (body.startsWith('#')) {
			const hex = body[1] === 'x' || body[1] === 'X';
			const code = Number.parseInt(body.slice(hex ? 2 : 1), hex ? 16 : 10);
			return isScalar(code) ? String.fromCodePoint(code) : '';
		}
		return NAMED[body.toLowerCase()] ?? match;
	});
}

const COMMENT = /<!--[\s\S]*?-->/g;
// A quoted attribute value may hold ">".
const TAG = /<(?:[^>"']|"[^"]*"|'[^']*')*>/g;
const BLOCK_TAG = /^<\/?(?:p|div|br|li|ul|ol|tr|td|th|h[1-6]|blockquote|section|article)\b/i;
const INVISIBLE = /[\p{Cc}\u200b-\u200f\u2028-\u202e\u2060-\u2069\ufeff]/gu;

/** Text as one line: no invisible character, single spaces, no space before punctuation. */
export function tidy(text: string): string {
	return text
		.replace(INVISIBLE, ' ')
		.replace(/\s+/g, ' ')
		.replace(/ ([,.;:!?])/g, '$1')
		.trim();
}

/** Source markup as one line of plain text. The page escapes it again on output. */
export function plainText(markup: string): string {
	return tidy(
		decodeEntities(
			markup.replace(COMMENT, '').replace(TAG, (tag) => (BLOCK_TAG.test(tag) ? ' ' : '')),
		),
	);
}

/** At most `max` characters. A longer text ends at a word, with an ellipsis. */
export function clamp(text: string, max: number): string {
	if (text.length <= max) return text;
	const head = text.slice(0, max - 1);
	const space = head.lastIndexOf(' ');
	return `${(space > max * 0.6 ? head.slice(0, space) : head).trimEnd()}…`;
}

export interface FeedItem {
	readonly title: string;
	readonly url: string;
	/** Publication time, ISO 8601 UTC. */
	readonly at: string;
}

const ITEM_START = /<(?:item|entry)(?=[\s>])/g;

/**
 * The text of each item in an RSS 2.0 or Atom document, from one item start to
 * the next. The document may be the head of a larger one, so the last block
 * can end in the middle of an item. A Worker has no XML parser.
 */
export function feedBlocks(xml: string): string[] {
	const starts = [...xml.matchAll(ITEM_START)].map((match) => match.index);
	return starts.map((start, i) => xml.slice(start, starts[i + 1] ?? xml.length));
}

const fieldPatterns = new Map<string, RegExp>();
const CDATA = /^\s*<!\[CDATA\[([\s\S]*?)\]\]>\s*$/;

function elementOf(
	block: string,
	name: string,
): { readonly tag: string; readonly raw: string } | null {
	let pattern = fieldPatterns.get(name);
	if (!pattern) {
		pattern = new RegExp(`(<${name}(?:\\s[^>]*)?(?<!/)>)([\\s\\S]*?)</${name}>`);
		fieldPatterns.set(name, pattern);
	}
	const match = block.match(pattern);
	return match ? { tag: match[1], raw: match[2] } : null;
}

/**
 * The content of the first `<name>` element in the block, or null when the
 * element is absent or cut short. CDATA comes back as written; other content
 * has its XML entities decoded.
 */
export function fieldOf(block: string, name: string): string | null {
	const element = elementOf(block, name);
	if (!element) return null;
	const cdata = element.raw.match(CDATA);
	return cdata ? cdata[1] : decodeEntities(element.raw);
}

/**
 * The content of an element as one line of plain text, or null. Tags are
 * removed only where the format says that the content is markup: an Atom
 * element of type "html" or "xhtml". Any other content is text, in which "<"
 * is a character: "p < 0.05", "Vec<T>". A CDATA section is a second way to
 * write the same characters as escaped text, so it does not make markup.
 */
export function textOf(block: string, name: string): string | null {
	const element = elementOf(block, name);
	if (!element) return null;
	const type = attrOf(element.tag, 'type');
	if (type === 'xhtml') return plainText(element.raw);
	const cdata = element.raw.match(CDATA);
	const text = cdata ? cdata[1] : decodeEntities(element.raw);
	if (type === 'html') return plainText(text);
	// Atom text is escaped once. Many RSS feeds escape the text of a title twice.
	return tidy(block.startsWith('<entry') ? text : decodeEntities(text));
}

/** The value of an attribute in the text of a start tag, or null. */
export function attrOf(tag: string, name: string): string | null {
	const match = tag.match(new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`));
	return match ? decodeEntities(match[1] ?? match[2] ?? '') : null;
}

const LINK_TAG = /<link\b[^>]*>/g;

// RSS: <link>url</link>. Atom: <link rel="alternate" href="url"/>.
function linkOf(block: string): string | null {
	const text = fieldOf(block, 'link')?.trim();
	if (text) return text;
	for (const [tag] of block.matchAll(LINK_TAG)) {
		const rel = attrOf(tag, 'rel');
		const href = attrOf(tag, 'href');
		if (href && (rel === null || rel === 'alternate')) return href.trim();
	}
	return null;
}

const DATE_FIELDS = ['pubDate', 'published', 'updated', 'dc:date'];

/** The publication time of an item as ISO 8601 UTC, or null. */
export function dateOf(block: string): string | null {
	for (const name of DATE_FIELDS) {
		const time = Date.parse(fieldOf(block, name)?.trim() ?? '');
		if (!Number.isNaN(time)) return new Date(time).toISOString();
	}
	return null;
}

/** Title, link and time of each whole item, in document order. */
export function parseFeed(xml: string, titleMax: number): FeedItem[] {
	return feedBlocks(xml).flatMap((block) => {
		const title = clamp(textOf(block, 'title') ?? '', titleMax);
		const url = linkOf(block);
		const at = dateOf(block);
		return title && url && at ? [{ title, url, at }] : [];
	});
}
