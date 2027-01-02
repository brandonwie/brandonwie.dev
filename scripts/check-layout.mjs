/**
 * Layout smoke checks on the built site (issue #89).
 *
 * Serves a build with serve-build.mjs, opens key pages in headless Chrome over
 * the DevTools protocol and measures element boxes. Each check holds an
 * alignment that a manual browser pass once found broken (PR #88): the
 * category tabs, the active tag chip, the about facts, the study charts on a
 * phone and the ADR rows. Every key page must also fit a phone without
 * scrolling sideways.
 *
 * Ads: the browser never requests one. Requests to the ad hosts are blocked
 * before the first navigation, and a test request per host must be reported
 * blocked before any site page loads. Each page in AD_PAGES is then filled
 * with placeholder units the way AdSense fills them and measured at 375, 768
 * and 1280 px; each page in AD_FREE_PAGES must hold no ad code; and the
 * navigation flows in FLOWS keep the ad script off ad-free pages.
 *
 *   node scripts/check-layout.mjs <build-dir> [--skip-without-browser]
 *
 * The browser is CHROME_PATH, else Google Chrome or Chromium where they
 * usually install. Exit 0: every check passed, or no browser was found and
 * --skip-without-browser was given. Exit 1: a check failed. Exit 2: the setup
 * failed (no build, no browser, a page that did not load).
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { constants, tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const DESKTOP = { width: 1280, height: 900, label: '1280' };
const TABLET = { width: 768, height: 1024, label: '768' };
const PHONE = { width: 375, height: 812, label: '375' };
const WAIT_MS = 30_000;
/*
  Chrome 159 on macOS ends a headless run by itself about 30 seconds after the
  start (exit code 0, also on about:blank), and the checks take longer than
  that. A new browser takes over before then.
*/
const BROWSER_LIFE_MS = 20_000;

/*
  Hosts that serve ads, consent messages or ad measurement. No request may
  reach them. Chrome's resolver answers "not found" for each, and
  Network.setBlockedURLs blocks each before the first navigation. The
  `layout-check-canary` subdomain of each host resolves to 127.0.0.1 instead,
  so the blocking can be proven without leaving the machine.
*/
const AD_HOSTS = [
	'googlesyndication.com',
	'doubleclick.net',
	'googleadservices.com',
	'adtrafficquality.google',
	'fundingchoicesmessages.google.com',
	'googletagservices.com',
];
const CANARY = 'layout-check-canary';

/*
  The sources `/wire` reads in the browser (next/src/wire/sources/). A check must
  not depend on them, and without their titles the ad density of that page counts
  only the site's own text.
*/
const WIRE_HOSTS = ['hn.algolia.com', 'huggingface.co', 'public.api.bsky.app', 'bsky.network'];

/** The unit heights and the density cap the ad planner uses. */
const AD_BUDGET = JSON.parse(
	readFileSync(new URL('../next/src/ads/ad-budget.json', import.meta.url), 'utf8'),
);

/** The in-page links and the visualizers' scrollable diagrams of a DSA course. */
const COURSE_CONTROLS = '.study__toc a, [role="group"][tabindex="0"]';

/*
  Pages that render manual ad units. A page type that gets units adds a row:
    path   the English path; the Korean twin under /ko is checked too
    units  the number of units the page renders, or { en, ko } when they differ
    ko     false for a page with no Korean twin
    controls  optional selector for the page's own controls that a unit must
              keep 24 px from, beyond buttons, fields, summaries and tabs
  An article's count follows its ad plan (next/src/ads/article-ad-plan.ts), so
  its row changes when the post does.
*/
const AD_PAGES = [
	{ path: '/posts/ai-code-review-confusion-patterns', units: 7 },
	{ path: '/posts/traefik-keycloak-forwardauth', units: 4 },
	{ path: '/posts/security-groups-fundamentals', units: { en: 4, ko: 3 } },
	{ path: '/posts/amplitude-export-api-format', units: 1 },
	{ path: '/', units: 3 },
	{ path: '/about', units: 3 },
	{ path: '/system/b3', units: 3, controls: '.s3b__graph, .s3b__adrscroll' },
	{ path: '/wire', units: 1, controls: '.wire-nav a, .wire-field__svg, .wire__list a' },
	{ path: '/wire/archive', units: 1, controls: '.wire-nav a, .archive-day a, .wire-notes a' },
	{
		path: '/wire/models',
		units: 1,
		controls: '.wire-nav a, .rank-table, .wire-case a, .wire-notes a',
	},
	{ path: '/study', units: 1 },
	{ path: '/study/dsa-i', units: 3, controls: COURSE_CONTROLS },
	{ path: '/study/dsa-ii', units: 3, controls: COURSE_CONTROLS },
	{ path: '/study/dsa-iii', units: 3, controls: COURSE_CONTROLS },
	{ path: '/study/dsa-iv', units: 4, controls: COURSE_CONTROLS },
	{ path: '/study/aws-ai-practitioner', units: 6, controls: '.study__toc a' },
];

/** Routes that never render ads (next/src/ads/ad-routes.ts). */
const AD_FREE_PAGES = [
	'/system',
	'/ko/system',
	'/privacy',
	'/ko/privacy',
	'/feed',
	'/ko/feed',
	'/talks/my-career',
	'/layout-check-missing-page',
];

// --- Checks. Each runs inside the page and returns { checked, failures }. ---

function tabsCentered() {
	const failures = [];
	const buttons = [...document.querySelectorAll('.index__tabs button')];
	const rows = new Map();
	for (const button of buttons) {
		const box = button.getBoundingClientRect();
		const name = button.firstChild?.textContent.trim() ?? '';
		const style = getComputedStyle(button);
		const contentTop = box.top + parseFloat(style.borderTopWidth) + parseFloat(style.paddingTop);
		const contentBottom =
			box.bottom - parseFloat(style.borderBottomWidth) - parseFloat(style.paddingBottom);
		const middle = (contentTop + contentBottom) / 2;
		for (const node of button.childNodes) {
			let part;
			if (node.nodeType === Node.TEXT_NODE) {
				if (!node.textContent.trim()) continue;
				const range = document.createRange();
				range.selectNodeContents(node);
				part = range.getBoundingClientRect();
			} else if (node.nodeType === Node.ELEMENT_NODE) {
				part = node.getBoundingClientRect();
			} else {
				continue;
			}
			const offset = part.top + part.height / 2 - middle;
			if (Math.abs(offset) > 1.5)
				failures.push(
					`tab "${name}": a part sits ${offset.toFixed(1)}px off the middle of the tab's content`,
				);
		}
		const row = Math.round(box.top / box.height);
		if (!rows.has(row)) rows.set(row, []);
		rows.get(row).push({ name, top: box.top, bottom: box.bottom });
	}
	for (const tabs of rows.values()) {
		const top = Math.min(...tabs.map((tab) => tab.top));
		const bottom = Math.max(...tabs.map((tab) => tab.bottom));
		for (const tab of tabs)
			if (tab.top - top > 1 || bottom - tab.bottom > 1)
				failures.push(`tab "${tab.name}" does not line up with the other tabs in its row`);
	}
	return { checked: buttons.length, failures };
}

async function tagChipGap() {
	const deadline = Date.now() + 10_000;
	let chip = document.querySelector('.index__summary .tag');
	while (!chip && Date.now() < deadline) {
		await new Promise((resolve) => setTimeout(resolve, 50));
		chip = document.querySelector('.index__summary .tag');
	}
	if (!chip) return { checked: 0, failures: ['the active tag chip did not render'] };
	const mark = chip.querySelector('span');
	let textRight = -Infinity;
	for (const node of chip.childNodes) {
		if (node === mark) break;
		if (node.nodeType !== Node.TEXT_NODE || !node.textContent.trim()) continue;
		const range = document.createRange();
		range.selectNodeContents(node);
		textRight = Math.max(textRight, range.getBoundingClientRect().right);
	}
	const gap = mark.getBoundingClientRect().left - textRight;
	return {
		checked: 1,
		failures: gap < 2 ? [`the × of the tag chip sits ${gap.toFixed(1)}px from its text`] : [],
	};
}

async function selectedCategoryInView() {
	const strip = document.querySelector('.index__tabs');
	const name = new URLSearchParams(location.search).get('category');
	const deadline = Date.now() + 5000;
	while (strip && Date.now() < deadline) {
		await new Promise(requestAnimationFrame);
		const button = strip.querySelector('[aria-pressed="true"]');
		if (button?.firstChild.textContent.trim() !== name) continue;
		const tab = button.getBoundingClientRect();
		const bounds = strip.getBoundingClientRect();
		if (tab.left >= bounds.left - 1 && tab.right <= bounds.right + 1) {
			return { checked: 1, failures: [] };
		}
	}
	return { checked: 0, failures: [`selected category "${name}" is not in view`] };
}

async function sectionJump() {
	const rail = document.querySelector('.post__rail');
	const links = rail?.querySelectorAll('.toc a');
	if (!links?.length) return { checked: 0, failures: ['no contents links'] };
	const link = links[Math.floor(links.length * 0.75)];
	link.click();
	const deadline = Date.now() + 5000;
	while (Date.now() < deadline) {
		await new Promise(requestAnimationFrame);
		if (link.getAttribute('aria-current') !== 'location') continue;
		const item = link.getBoundingClientRect();
		const box = rail.getBoundingClientRect();
		if (item.top < box.top - 1 || item.bottom > box.bottom + 1) continue;
		const top = document.querySelector(':target')?.getBoundingClientRect().top;
		const inset = parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop);
		if (Math.abs(top - inset) <= 1) return { checked: 1, failures: [] };
		return { checked: 1, failures: [`heading landed at ${top}px instead of ${inset}px`] };
	}
	return { checked: 0, failures: ['the jumped-to section is not marked and visible in the rail'] };
}

function factsAtTop() {
	const failures = [];
	const cells = [...document.querySelectorAll('.about__facts > div')];
	for (const cell of cells) {
		const value = cell.querySelector('dd');
		const offset = value.getBoundingClientRect().top - cell.getBoundingClientRect().top;
		if (Math.abs(offset) > 1)
			failures.push(
				`fact "${value.textContent.trim()}" starts ${offset.toFixed(1)}px below the top of its cell`,
			);
	}
	return { checked: cells.length, failures };
}

function studyChartsFit() {
	const failures = [];
	const charts = [...document.querySelectorAll('.study-card svg[role="img"]')];
	for (const chart of charts) {
		const name = chart.getAttribute('aria-label') ?? 'chart';
		const frame = chart.parentElement;
		if (frame.scrollWidth > frame.clientWidth + 1)
			failures.push(
				`"${name}" scrolls sideways: ${frame.scrollWidth}px in a ${frame.clientWidth}px frame`,
			);
		const [x0, y0, width, height] = chart
			.getAttribute('viewBox')
			.split(/[\s,]+/)
			.map(Number);
		for (const text of chart.querySelectorAll('text')) {
			const box = text.getBBox();
			if (box.width === 0) continue;
			if (
				box.x < x0 - 0.5 ||
				box.y < y0 - 0.5 ||
				box.x + box.width > x0 + width + 0.5 ||
				box.y + box.height > y0 + height + 0.5
			)
				failures.push(`"${name}": label "${text.textContent}" leaves the drawing area`);
		}
	}
	return { checked: charts.length, failures };
}

function chartLabelsReadable() {
	const failures = [];
	let checked = 0;
	for (const chart of document.querySelectorAll('.study-card svg[role="img"]')) {
		const scale = chart.getBoundingClientRect().width / chart.viewBox.baseVal.width;
		for (const text of chart.querySelectorAll('text')) {
			if (!text.textContent.trim()) continue;
			checked += 1;
			const size = parseFloat(getComputedStyle(text).fontSize) * scale;
			if (size < 12)
				failures.push(
					`"${chart.getAttribute('aria-label')}": label "${text.textContent.trim()}" renders at ${size.toFixed(1)}px`,
				);
		}
	}
	return { checked, failures };
}

function adrBaselines() {
	const failures = [];
	const rows = [...document.querySelectorAll('.s3b__adrlist > li')];
	for (const row of rows) {
		const marks = [...row.children].map((cell) => {
			const mark = document.createElement('span');
			mark.style.cssText = 'display:inline-block;width:0;height:0';
			cell.prepend(mark);
			return mark;
		});
		const baselines = marks.map((mark) => mark.getBoundingClientRect().bottom);
		for (const mark of marks) mark.remove();
		const spread = Math.max(...baselines) - Math.min(...baselines);
		if (spread > 0.5)
			failures.push(
				`ADR row "${row.textContent.trim().slice(0, 40)}": baselines differ by ${spread.toFixed(1)}px`,
			);
	}
	return { checked: rows.length, failures };
}

function wireSelectSpacing() {
	const controls = [...document.querySelectorAll('.wire-history select')];
	const failures = [];
	for (const control of controls) {
		const field = getComputedStyle(control);
		const arrow = getComputedStyle(control.parentElement, '::after');
		const sample = document.createElement('span');
		sample.style.cssText = 'position:absolute;white-space:nowrap';
		sample.style.font = field.font;
		sample.style.letterSpacing = field.letterSpacing;
		sample.textContent = control.selectedOptions[0].text;
		document.body.appendChild(sample);
		const room =
			control.clientWidth - parseFloat(field.paddingLeft) - parseFloat(field.paddingRight);
		const text = sample.getBoundingClientRect().width;
		sample.remove();
		if (
			arrow.content === 'none' ||
			!(parseFloat(arrow.right) >= 12) ||
			arrow.pointerEvents !== 'none'
		)
			failures.push('Missing or misplaced select arrow for ' + control.value);
		if (room + 1 < text) failures.push('Clipped selection for ' + control.value);
	}
	return { checked: controls.length, failures };
}

function noSideScroll() {
	// innerWidth follows the zoom a phone applies to fit wide content; the
	// root's clientWidth stays the layout width.
	const width = document.documentElement.clientWidth;
	const extra = document.documentElement.scrollWidth - width;
	if (extra <= 0) return { checked: 1, failures: [] };
	const wide = [...document.body.querySelectorAll('*')]
		.filter((element) => {
			const right = element.getBoundingClientRect().right;
			return right > width + 1 && right > element.parentElement.getBoundingClientRect().right + 1;
		})
		.slice(0, 3)
		.map(
			(element) =>
				element.tagName.toLowerCase() +
				(element.className ? `.${String(element.className).split(' ')[0]}` : ''),
		);
	return { checked: 1, failures: [`the page scrolls ${extra}px sideways (${wide.join(', ')})`] };
}

/**
 * Fills every ad slot of the page the way AdSense does, then measures it.
 *
 * AdSense reads the width of each pending <ins> when the unit is pushed and
 * renders the ad at that width; each unit here gets a frame of that width and
 * of its planned height, frame and label included. Then the unit must not be
 * cut off, the page must not scroll sideways, the units must stay within the
 * density cap on a phone, sit apart from each other and from controls, and
 * take no space when they do not fill.
 */
async function adUnitsHold({ units, heights, maxDensity, anchor, controls: pageControls }) {
	const failures = [];
	const settle = () =>
		new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
	const until = async (test) => {
		const deadline = Date.now() + 5000;
		while (!test()) {
			if (Date.now() > deadline) return false;
			await settle();
		}
		return true;
	};
	const height = (element) => element.getBoundingClientRect().height;
	const main = document.querySelector('main');
	if (!main) return { checked: 0, failures: ['the page has no main element'] };
	const slots = [...document.querySelectorAll('.ad-slot')];
	const name = (slot) => slot.dataset.adKey ?? slot.dataset.adUnit;
	// The height the page has without its units, measured at the same moment.
	const withoutSlots = () => {
		for (const slot of slots) slot.style.display = 'none';
		const value = height(main);
		for (const slot of slots) slot.style.removeProperty('display');
		return value;
	};

	// Late content (diagrams, comments) moves the page; wait until it rests.
	let last = -1;
	for (let still = 0, frames = 0; still < 10 && frames < 300; frames += 1) {
		await settle();
		const now = height(main);
		still = now === last ? still + 1 : 0;
		last = now;
	}

	if (slots.length !== units) failures.push(`expected ${units} ad units, found ${slots.length}`);
	if (new Set(slots.map(name)).size !== slots.length) failures.push('two ad units share a key');
	const scripts = document.querySelectorAll('script[src*="/pagead/js/adsbygoogle.js"]').length;
	if (slots.length && !scripts) failures.push('the page renders ad units but not the ad script');
	if (scripts > 1) failures.push(`the page holds the ad script ${scripts} times`);
	const header = document.querySelector('.site-header');
	if (!header) failures.push('the page has no header');
	const above = header ? header.getBoundingClientRect().top + window.scrollY : 0;
	if (above > 0.5) failures.push(`${above.toFixed(1)}px of space above the header`);

	for (const slot of slots) {
		const style = getComputedStyle(slot);
		if (height(slot) > 0) failures.push(`pending unit ${name(slot)} is ${height(slot)}px tall`);
		if (
			style.backgroundColor !== 'rgba(0, 0, 0, 0)' ||
			style.borderLeftColor !== 'rgba(0, 0, 0, 0)' ||
			style.borderRightColor !== 'rgba(0, 0, 0, 0)'
		)
			failures.push(`pending unit ${name(slot)} shows a frame`);
	}
	const content = withoutSlots();
	const pending = height(main) - content;
	if (Math.abs(pending) > 0.5) failures.push(`pending units add ${pending.toFixed(1)}px`);

	const setHeight = (fill, value) => {
		fill.ins.style.height = `${value}px`;
		fill.host.style.height = fill.frame.style.height = `${value}px`;
		fill.frame.height = String(Math.round(value));
	};
	const fills = [];
	for (const slot of slots) {
		const ins = slot.querySelector('ins.adsbygoogle');
		const planned = heights[slot.dataset.adUnit];
		if (!ins || !planned) {
			failures.push(`${name(slot)} has no <ins> or no planned height`);
			continue;
		}
		const width = ins.getBoundingClientRect().width;
		if (width <= 0) failures.push(`AdSense would measure ${width}px for ${name(slot)}`);
		const host = document.createElement('div');
		const frame = document.createElement('iframe');
		host.style.cssText = `display:inline-block;position:relative;overflow:hidden;margin:0;padding:0;border:0;width:${width}px`;
		frame.style.cssText = `position:absolute;top:0;left:0;border:0;width:${width}px`;
		frame.width = String(Math.round(width));
		frame.title = 'layout check placeholder';
		host.append(frame);
		ins.append(host);
		const fill = { slot, ins, host, frame, planned };
		setHeight(fill, planned);
		ins.setAttribute('data-adsbygoogle-status', 'done');
		// The second unit gets the answer AdSense gives when it fills a gap with suggestions.
		ins.setAttribute('data-ad-status', fills.length === 1 ? 'unfill-optimized' : 'filled');
		fills.push(fill);
	}
	if (!(await until(() => fills.every(({ slot }) => slot.dataset.adState === 'filled'))))
		failures.push('a filled unit did not show its frame');
	await settle();
	// The planned height is the whole unit: frame, label and ad.
	for (const fill of fills) setHeight(fill, Math.max(50, 2 * fill.planned - height(fill.slot)));
	await settle();

	const viewport = document.documentElement.clientWidth;
	for (const { slot, frame } of fills) {
		const box = frame.getBoundingClientRect();
		let left = Math.max(box.left, 0);
		let right = Math.min(box.right, viewport);
		for (let node = frame.parentElement; node; node = node.parentElement) {
			const style = getComputedStyle(node);
			if (style.overflowX === 'visible') continue;
			const edge = node.getBoundingClientRect();
			left = Math.max(left, edge.left + parseFloat(style.borderLeftWidth));
			right = Math.min(right, edge.right - parseFloat(style.borderRightWidth));
		}
		const clipped = box.width - Math.max(0, right - left);
		if (clipped > 0.5) failures.push(`${name(slot)}: ${clipped.toFixed(1)}px of the ad is cut off`);
	}

	const extra = document.documentElement.scrollWidth - viewport;
	if (extra > 0) failures.push(`with filled units the page scrolls ${extra}px sideways`);

	if (maxDensity !== null) {
		const ads = fills.reduce((sum, { slot }) => sum + height(slot), 0);
		const density = ads / (content + ads);
		if (density > maxDensity)
			failures.push(
				`ads take ${(density * 100).toFixed(1)}% of the content (${Math.round(ads)} of ${Math.round(content + ads)}px), above ${maxDensity * 100}%`,
			);
		// Better Ads counts Google's anchor ad once; the units alone leave it out.
		const withAnchor = (ads + anchor.height) / (content + ads);
		if (units > 0 && withAnchor > anchor.maxDensity)
			failures.push(
				`ads and the anchor take ${(withAnchor * 100).toFixed(1)}% of the content, above ${anchor.maxDensity * 100}%`,
			);
	}

	for (let i = 1; i < slots.length; i += 1) {
		const between = document.createRange();
		between.setStartAfter(slots[i - 1]);
		between.setEndBefore(slots[i]);
		if (!between.toString().trim())
			failures.push(`${name(slots[i - 1])} and ${name(slots[i])} have no content between them`);
	}

	const controls = [
		...document.querySelectorAll(
			['button, input, select, textarea, summary, [role="tab"]', pageControls]
				.filter(Boolean)
				.join(', '),
		),
	].filter((control) => {
		const box = control.getBoundingClientRect();
		if (control.closest('.ad-slot') || box.width === 0 || box.height === 0) return false;
		if (getComputedStyle(control).visibility === 'hidden') return false;
		for (let node = control; node; node = node.parentElement)
			if (getComputedStyle(node).position === 'fixed') return false;
		return true;
	});
	for (const { slot } of fills) {
		const unit = slot.getBoundingClientRect();
		for (const control of controls) {
			const box = control.getBoundingClientRect();
			const dx = Math.max(0, box.left - unit.right, unit.left - box.right);
			const dy = Math.max(0, box.top - unit.bottom, unit.top - box.bottom);
			const gap = Math.hypot(dx, dy);
			if (gap < 24) {
				const label = control.getAttribute('aria-label') ?? control.textContent.trim().slice(0, 30);
				failures.push(
					`${name(slot)} sits ${gap.toFixed(1)}px from ${control.localName} "${label}"`,
				);
			}
		}
	}

	for (const { ins } of fills) ins.setAttribute('data-ad-status', 'unfilled');
	if (!(await until(() => fills.every(({ slot }) => slot.hidden))))
		failures.push('an unfilled unit did not collapse');
	await settle();
	for (const { slot } of fills)
		if (height(slot) > 0) failures.push(`unfilled unit ${name(slot)} is ${height(slot)}px tall`);
	const unfilled = height(main) - withoutSlots();
	if (Math.abs(unfilled) > 0.5) failures.push(`unfilled units add ${unfilled.toFixed(1)}px`);

	return { checked: slots.length, failures };
}

function noAdCode() {
	const failures = [];
	const units = document.querySelectorAll('.ad-slot, ins.adsbygoogle').length;
	if (units) failures.push(`${units} ad units on an ad-free page`);
	if (document.querySelector('script[src*="/pagead/js/adsbygoogle.js"]'))
		failures.push('the ad script is on an ad-free page');
	if (document.documentElement.dataset.adScriptActive)
		failures.push('the ad lifecycle runs on an ad-free page');
	return { checked: 1, failures };
}

/**
 * A filtered list, and a visit to the search box, must request no list units.
 * The ad script is blocked, so `window.adsbygoogle` stays the plain queue that
 * holds every push, also one of a unit that left again.
 */
async function noListUnits() {
	const input = document.getElementById('search');
	const hydrated = () => Object.keys(input ?? {}).some((key) => key.startsWith('__reactFiber$'));
	for (let frame = 0; frame < 600 && !hydrated(); frame += 1)
		await new Promise(requestAnimationFrame);
	if (!hydrated()) return { checked: 0, failures: ['the search box did not hydrate'] };
	for (let frame = 0; frame < 60; frame += 1) await new Promise(requestAnimationFrame);
	const failures = [];
	const count = document.querySelectorAll('.ad-slot').length;
	if (count) failures.push(`found ${count} ad units on a filtered list`);
	const pushes = (window.adsbygoogle ?? []).length;
	if (pushes) failures.push(`${pushes} ad units were requested on a filtered list`);
	return { checked: 1, failures };
}

const AD_VIEWPORTS = [PHONE, TABLET, DESKTOP];

/** Each AD_PAGES row in each of its locales: `{ path, units, controls }`. */
function adPageVariants() {
	return AD_PAGES.flatMap(({ path, units, ko = true, controls = null }) => {
		const count = (locale) => (typeof units === 'number' ? units : units[locale]);
		const variants = [{ path, units: count('en'), controls }];
		if (ko)
			variants.push({ path: path === '/' ? '/ko' : `/ko${path}`, units: count('ko'), controls });
		return variants;
	});
}

const PAGES = [
	...['/wire/archive', '/ko/wire/archive', '/wire/models', '/ko/wire/models'].map((path) => ({
		path,
		viewport: { width: 320, height: 760, label: '320' },
		checks: [
			['select arrows have an inset and leave room for the value', wireSelectSpacing],
			['the archive has no sideways page scroll', noSideScroll],
		],
	})),
	{
		path: '/',
		viewport: DESKTOP,
		checks: [['the category tabs center and line up', tabsCentered]],
	},
	{
		path: '/ko',
		viewport: DESKTOP,
		checks: [['the category tabs center and line up', tabsCentered]],
	},
	{
		path: '/ko?category=process',
		viewport: PHONE,
		checks: [['the linked category is visible in the strip', selectedCategoryInView]],
	},
	{
		path: '/posts/traefik-keycloak-forwardauth',
		viewport: DESKTOP,
		checks: [['a jump keeps the heading and its contents entry in view', sectionJump]],
	},
	{
		path: '/?tag=layout-check',
		viewport: DESKTOP,
		checks: [['the tag chip keeps a gap before its ×', tagChipGap]],
	},
	{
		path: '/about',
		viewport: DESKTOP,
		checks: [['each fact starts at the top of its cell', factsAtTop]],
	},
	{
		path: '/system/b3',
		viewport: DESKTOP,
		checks: [['the ADR rows share one baseline', adrBaselines]],
	},
	...['/study/dsa-ii', '/study/dsa-iii', '/study/dsa-iv'].map((path) => ({
		path,
		viewport: PHONE,
		checks: [['the chart labels render at 12px or more', chartLabelsReadable]],
	})),
	...[
		'/',
		'/ko',
		'/about',
		'/study/dsa-i',
		'/system/b3',
		'/posts/traefik-keycloak-forwardauth',
		'/ko/posts/traefik-keycloak-forwardauth',
	].map((path) => ({
		path,
		viewport: PHONE,
		checks: [
			['the page does not scroll sideways', noSideScroll],
			...(path === '/about' ? [['each fact starts at the top of its cell', factsAtTop]] : []),
			...(path === '/study/dsa-i' ? [['the charts fit the phone', studyChartsFit]] : []),
		],
	})),
	...adPageVariants().flatMap(({ path, units, controls }) =>
		AD_VIEWPORTS.map((viewport) => ({
			path,
			viewport,
			checks: [
				[
					'filled ad units fit, stay apart and collapse when unfilled',
					adUnitsHold,
					{
						units,
						controls,
						heights: AD_BUDGET.mobileUnitHeightPx,
						maxDensity: viewport === PHONE ? AD_BUDGET.maxMobileDensity : null,
						anchor: {
							height: AD_BUDGET.anchorHeightPx,
							maxDensity: AD_BUDGET.maxMobileDensityWithAnchor,
						},
					},
				],
			],
		})),
	),
	...['/?category=process', '/ko?category=process', '/?q=layout-check', '/#search'].map((path) => ({
		path,
		viewport: PHONE,
		checks: [['a filtered list mounts no ad units', noListUnits]],
	})),
	...AD_FREE_PAGES.map((path) => ({
		path,
		viewport: PHONE,
		checks: [['the page holds no ad code', noAdCode]],
	})),
];

/** True when a path renders ad units: an article, or a row of AD_PAGES. */
function hasAds(path) {
	const route = path.replace(/^\/ko(?=\/|$)/, '') || '/';
	return /^\/posts\/[^/]+$/.test(route) || AD_PAGES.some((row) => row.path === route);
}

/*
  Navigation flows. Each step clicks a link or goes Back, then waits for the
  address. A step that leaves an ad page for an ad-free page must load a new
  document without the ad script; every other step stays in the same document.
*/
const FLOWS = [
	{
		name: 'a link between two articles stays a client navigation',
		start: '/posts/traefik-keycloak-forwardauth',
		steps: [
			{
				click: 'main a[href="/posts/websocket-architecture"]',
				to: '/posts/websocket-architecture',
			},
		],
	},
	{
		name: 'the footer link from an article to the privacy page loads a new document',
		start: '/posts/traefik-keycloak-forwardauth',
		steps: [{ click: '.site-footer a[href="/privacy"]', to: '/privacy' }],
	},
	{
		name: 'the footer link from a Korean article to the feed loads a new document',
		start: '/ko/posts/traefik-keycloak-forwardauth',
		steps: [{ click: '.site-footer a[href="/ko/feed"]', to: '/ko/feed' }],
	},
	{
		name: 'Back from an article to the index keeps the ad script only if the index has ads',
		start: '/privacy',
		steps: [
			{ click: '.site-header a[href="/"]', to: '/' },
			{
				click: 'main a[href="/posts/traefik-keycloak-forwardauth"]',
				to: '/posts/traefik-keycloak-forwardauth',
			},
			{ back: true, to: '/' },
		],
	},
	{
		name: 'Back from an ad page to an ad-free page loads a new document',
		start: '/privacy',
		steps: [
			{ click: '.site-header a[href="/"]', to: '/' },
			{ back: true, to: '/privacy' },
		],
	},
	{
		name: 'links between ad pages of different sections stay in one document',
		start: '/study',
		steps: [
			{ click: 'main a[href="/study/dsa-i"]', to: '/study/dsa-i' },
			{ click: '.site-header a[href="/about"]', to: '/about' },
			{ back: true, to: '/study/dsa-i' },
		],
	},
];

/**
 * Ad pages on which a client error must show the error page without reloading,
 * and leaving that error screen for an ad-free page must load a new document
 * without the ad script.
 */
const CRASH_FLOWS = [
	{
		name: 'a client error shows the error page without reloading and a footer privacy link loads a new document',
		start: '/',
		leave: { click: '.site-footer a[href="/privacy"]', to: '/privacy' },
	},
	{
		name: 'a client error shows the error page without reloading and a footer privacy link loads a new document',
		start: '/about',
		leave: { click: '.site-footer a[href="/privacy"]', to: '/privacy' },
	},
	{
		name: 'a client error after client navigation shows the error page without reloading and Back loads a new document',
		start: '/privacy',
		enter: { click: '.site-header a[href="/"]', to: '/' },
		leave: { back: true, to: '/privacy' },
	},
];

// --- Browser, server and DevTools protocol. ---

class SetupError extends Error {}

function within(promise, what) {
	let timer;
	const limit = new Promise((_, reject) => {
		timer = setTimeout(
			() => reject(new SetupError(`timed out after ${WAIT_MS} ms: ${what}`)),
			WAIT_MS,
		);
	});
	return Promise.race([promise, limit]).finally(() => clearTimeout(timer));
}

function findBrowser() {
	if (process.env.CHROME_PATH) return process.env.CHROME_PATH;
	const apps = [
		'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
		'/Applications/Chromium.app/Contents/MacOS/Chromium',
	];
	const names = ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser'];
	const onPath = (process.env.PATH ?? '')
		.split(delimiter)
		.flatMap((dir) => names.map((name) => join(dir, name)));
	return [...apps, ...onPath].find((candidate) => existsSync(candidate)) ?? null;
}

function readLine(child, stream, pattern, what) {
	return within(
		new Promise((resolve, reject) => {
			let seen = '';
			child[stream].on('data', (chunk) => {
				seen += chunk;
				const match = seen.match(pattern);
				if (match) resolve(match[1]);
			});
			child.on('exit', (code) =>
				reject(
					new SetupError(
						`${what} exited (${code}) before it was ready: ${seen.trim().slice(-400)}`,
					),
				),
			);
		}),
		what,
	);
}

function stop(child) {
	if (child.exitCode !== null || child.signalCode !== null) return Promise.resolve();
	return new Promise((resolve) => {
		child.once('exit', resolve);
		child.kill();
	});
}

class DevTools {
	#socket;
	#next = 0;
	#calls = new Map();
	#listeners = new Set();

	static async open(url) {
		const socket = new WebSocket(url);
		await within(
			new Promise((resolve, reject) => {
				socket.addEventListener('open', resolve, { once: true });
				socket.addEventListener('error', () => reject(new SetupError('cannot reach the browser')), {
					once: true,
				});
			}),
			'the browser connection',
		);
		return new DevTools(socket);
	}

	constructor(socket) {
		this.#socket = socket;
		socket.addEventListener('message', (event) => {
			const message = JSON.parse(event.data);
			const call = this.#calls.get(message.id);
			if (call) {
				this.#calls.delete(message.id);
				if (message.error) call.reject(new SetupError(`${call.method}: ${message.error.message}`));
				else call.resolve(message.result);
				return;
			}
			for (const listener of this.#listeners) listener(message);
		});
	}

	send(method, params = {}, sessionId) {
		const id = ++this.#next;
		this.#socket.send(JSON.stringify({ id, method, params, sessionId }));
		return within(
			new Promise((resolve, reject) => this.#calls.set(id, { method, resolve, reject })),
			method,
		);
	}

	/** Calls `listener` with every event until the connection closes. */
	on(listener) {
		this.#listeners.add(listener);
	}

	next(method, sessionId) {
		return within(
			new Promise((resolve) => {
				const listener = (message) => {
					if (message.method !== method || message.sessionId !== sessionId) return;
					this.#listeners.delete(listener);
					resolve(message.params);
				};
				this.#listeners.add(listener);
			}),
			method,
		);
	}

	close() {
		this.#socket.close();
	}
}

async function evaluate(devtools, sessionId, expression) {
	const { result, exceptionDetails } = await devtools.send(
		'Runtime.evaluate',
		{ expression, awaitPromise: true, returnByValue: true },
		sessionId,
	);
	if (exceptionDetails)
		throw new SetupError(exceptionDetails.exception?.description ?? exceptionDetails.text);
	return result.value;
}

const isAdHost = (url) => {
	try {
		const { hostname } = new URL(url);
		return AD_HOSTS.some((host) => hostname === host || hostname.endsWith(`.${host}`));
	} catch {
		return false;
	}
};

/**
 * Blocks every ad host for the session, then proves it: a page from the local
 * server (the build's 404 page, which holds no ad code) loads one script from
 * the canary subdomain of each host, and Chrome must report each one blocked.
 * Returns a counter of the ad requests blocked since.
 */
async function blockAdRequests(devtools, sessionId, origin) {
	const requests = new Map();
	const blocked = { canaries: new Set(), ads: 0, leak: null };
	devtools.on((message) => {
		if (message.sessionId !== sessionId) return;
		const { method, params } = message;
		if (method === 'Network.requestWillBeSent') requests.set(params.requestId, params.request.url);
		if (method === 'Network.loadingFailed' && params.blockedReason === 'inspector') {
			const url = requests.get(params.requestId) ?? '';
			if (new URL(url, origin).hostname.startsWith(`${CANARY}.`)) blocked.canaries.add(url);
			else if (isAdHost(url)) blocked.ads += 1;
		}
		if (method === 'Network.responseReceived' && isAdHost(params.response.url))
			blocked.leak ??= params.response.url;
	});
	await devtools.send('Network.enable', {}, sessionId);
	// `urls` is deprecated and `urlPatterns` is newer than some Chromium builds;
	// each browser applies the one it knows, and the canaries prove which works.
	await devtools.send(
		'Network.setBlockedURLs',
		{
			urls: AD_HOSTS.map((host) => `*${host}*`),
			urlPatterns: AD_HOSTS.flatMap((host) => [
				{ urlPattern: `*://${host}:*/*`, block: true },
				{ urlPattern: `*://*.${host}:*/*`, block: true },
			]),
		},
		sessionId,
	);

	const loaded = devtools.next('Page.loadEventFired', sessionId);
	await devtools.send('Page.navigate', { url: `${origin}/${CANARY}` }, sessionId);
	await loaded;
	const { port } = new URL(origin);
	const canaries = AD_HOSTS.map((host) => `http://${CANARY}.${host}:${port}/${CANARY}.js`);
	await evaluate(
		devtools,
		sessionId,
		`Promise.all(${JSON.stringify(canaries)}.map((src) => new Promise((done) => {
			const script = document.createElement('script');
			script.src = src;
			script.onload = script.onerror = done;
			document.head.append(script);
		})))`,
	);
	const missing = canaries.filter((url) => !blocked.canaries.has(url));
	if (missing.length)
		throw new SetupError(
			`ad requests are not blocked; Chrome let these test requests through: ${missing.join(', ')}`,
		);
	return blocked;
}

async function checkPage(devtools, sessionId, origin, page) {
	const { width, height } = page.viewport;
	await devtools.send(
		'Emulation.setDeviceMetricsOverride',
		{ width, height, deviceScaleFactor: 1, mobile: width < 600 },
		sessionId,
	);
	const loaded = devtools.next('Page.loadEventFired', sessionId);
	const { errorText } = await devtools.send(
		'Page.navigate',
		{ url: origin + page.path },
		sessionId,
	);
	if (errorText) throw new SetupError(`${page.path}: ${errorText}`);
	await loaded;
	await evaluate(
		devtools,
		sessionId,
		'document.fonts.ready.then(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))))',
	);
	const results = [];
	for (const [name, run, input = null] of page.checks) {
		const { checked, failures } = await evaluate(
			devtools,
			sessionId,
			`(${run})(${JSON.stringify(input)})`,
		);
		results.push({
			name,
			checked,
			failures: checked === 0 && failures.length === 0 ? ['found nothing to measure'] : failures,
		});
	}
	return results;
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** The page state a flow step waits on, or null while a document is replaced. */
async function flowState(devtools, sessionId, token, selector) {
	try {
		return await evaluate(
			devtools,
			sessionId,
			`(() => {
				const target = ${JSON.stringify(selector)} && document.querySelector(${JSON.stringify(selector)});
				return {
					path: location.pathname,
					ready: document.readyState === 'complete',
					sameDocument: window.__layoutCheckDocument === ${JSON.stringify(token)},
					adScript: Boolean(document.querySelector('script[src*="/pagead/js/adsbygoogle.js"]')),
					adScriptActive: document.documentElement.dataset.adScriptActive === '1',
					hydrated: Boolean(target) && Object.keys(target).some((key) => key.startsWith('__reactProps$')),
				};
			})()`,
		);
	} catch (error) {
		if (error instanceof SetupError) return null;
		throw error;
	}
}

async function waitFlow(devtools, sessionId, token, selector, test, ms = 10_000) {
	const deadline = Date.now() + ms;
	let state = null;
	while (Date.now() < deadline) {
		state = await flowState(devtools, sessionId, token, selector);
		if (state && test(state)) return state;
		await sleep(100);
	}
	return state;
}

async function checkFlow(devtools, sessionId, origin, flow) {
	await devtools.send(
		'Emulation.setDeviceMetricsOverride',
		{ width: DESKTOP.width, height: DESKTOP.height, deviceScaleFactor: 1, mobile: false },
		sessionId,
	);
	const loaded = devtools.next('Page.loadEventFired', sessionId);
	await devtools.send('Page.navigate', { url: origin + flow.start }, sessionId);
	await loaded;
	let from = flow.start;
	for (const step of flow.steps) {
		const token = `${Date.now()}-${Math.random()}`;
		if (step.click) {
			const ready = await waitFlow(
				devtools,
				sessionId,
				token,
				step.click,
				(state) => state.hydrated,
			);
			if (!ready?.hydrated) return [`${from}: no hydrated link matches ${step.click}`];
		}
		await evaluate(devtools, sessionId, `window.__layoutCheckDocument = ${JSON.stringify(token)}`);
		await evaluate(
			devtools,
			sessionId,
			step.back
				? 'history.back()'
				: `document.querySelector(${JSON.stringify(step.click)}).click()`,
		);
		const newDocument = hasAds(from) && !hasAds(step.to);
		let state = await waitFlow(
			devtools,
			sessionId,
			token,
			null,
			(now) => now.path === step.to && now.ready && (!newDocument || !now.sameDocument),
		);
		// A reload that keeps an ad-free page clean starts after the address changes.
		if (state && !newDocument) {
			await sleep(1500);
			state = await waitFlow(devtools, sessionId, token, null, (now) => now.ready);
		}
		const what = `${from} -> ${step.back ? 'Back' : step.click}`;
		if (!state || state.path !== step.to) return [`${what}: ended on ${state?.path ?? 'no page'}`];
		if (newDocument && state.sameDocument) return [`${what}: stayed in the same document`];
		if (!newDocument && !state.sameDocument) return [`${what}: loaded a new document`];
		if (newDocument && state.adScript) return [`${what}: the ad script came along`];
		if (hasAds(step.to) && !state.adScript) return [`${what}: the ad script is missing`];
		from = step.to;
	}
	return [];
}

/**
 * Throws in a client component of an ad page. The error boundary unmounts the
 * page at the same address; a reload there would repeat the error and request
 * ads without end, and leaving the error screen for an ad-free page must load
 * a new document without the ad script.
 */
async function checkCrash(devtools, sessionId, origin, crash) {
	await devtools.send(
		'Emulation.setDeviceMetricsOverride',
		{ width: DESKTOP.width, height: DESKTOP.height, deviceScaleFactor: 1, mobile: false },
		sessionId,
	);
	const loaded = devtools.next('Page.loadEventFired', sessionId);
	await devtools.send('Page.navigate', { url: origin + crash.start }, sessionId);
	await loaded;
	if (crash.enter) {
		const enterToken = `${Date.now()}-${Math.random()}`;
		const enterReady = await waitFlow(
			devtools,
			sessionId,
			enterToken,
			crash.enter.click,
			(state) => state.hydrated,
		);
		if (!enterReady?.hydrated)
			return [`${crash.start}: no hydrated link matches ${crash.enter.click}`];
		await evaluate(
			devtools,
			sessionId,
			`window.__layoutCheckDocument = ${JSON.stringify(enterToken)}`,
		);
		await evaluate(
			devtools,
			sessionId,
			`document.querySelector(${JSON.stringify(crash.enter.click)}).click()`,
		);
		const entered = await waitFlow(
			devtools,
			sessionId,
			enterToken,
			null,
			(now) => now.path === crash.enter.to && now.ready && now.adScript && now.adScriptActive,
		);
		if (!entered || entered.path !== crash.enter.to)
			return [`${crash.start} -> ${crash.enter.click}: ended on ${entered?.path ?? 'no page'}`];
		if (!entered.sameDocument)
			return [`${crash.start} -> ${crash.enter.click}: loaded a new document`];
		if (!entered.adScript || !entered.adScriptActive)
			return [`${crash.start} -> ${crash.enter.click}: the ad lifecycle did not activate`];
	}
	const path = crash.enter?.to ?? crash.start;
	const control = '.site-header button';
	const token = `${Date.now()}-${Math.random()}`;
	const ready = await waitFlow(
		devtools,
		sessionId,
		token,
		control,
		(state) => state.hydrated && state.adScriptActive,
	);
	if (!ready?.hydrated) return [`${path}: the header did not hydrate`];
	if (!ready?.adScriptActive) return [`${path}: the ad lifecycle did not activate`];
	await evaluate(devtools, sessionId, `window.__layoutCheckDocument = ${JSON.stringify(token)}`);
	const title = `document.querySelector('h1')?.textContent ?? ''`;
	const before = await evaluate(devtools, sessionId, title);
	const thrown = await evaluate(
		devtools,
		sessionId,
		`(() => {
			const element = document.querySelector(${JSON.stringify(control)});
			const key = Object.keys(element).find((name) => name.startsWith('__reactFiber$'));
			for (let fiber = element[key]; fiber; fiber = fiber.return) {
				const dispatch = typeof fiber.type === 'function' && fiber.memoizedState?.queue?.dispatch;
				if (!dispatch) continue;
				dispatch(() => { throw new Error('layout check: forced render error'); });
				return true;
			}
			return false;
		})()`,
	);
	if (!thrown) return [`${path}: found no component to throw in`];
	await sleep(1500);
	const state = await waitFlow(devtools, sessionId, token, null, (now) => now.ready);
	if (!state?.sameDocument) return [`${path}: the page reloaded after a client error`];
	const after = await evaluate(devtools, sessionId, title);
	if (after === before) return [`${path}: the forced error did not reach the error page`];

	const what = `${path} (after error) -> ${crash.leave.back ? 'Back' : crash.leave.click}`;
	if (crash.leave.click) {
		const leaveReady = await waitFlow(
			devtools,
			sessionId,
			token,
			crash.leave.click,
			(now) => now.hydrated,
		);
		if (!leaveReady?.hydrated)
			return [`${what}: no hydrated link matches ${crash.leave.click} on the error page`];
	}
	await evaluate(
		devtools,
		sessionId,
		crash.leave.back
			? 'history.back()'
			: `document.querySelector(${JSON.stringify(crash.leave.click)}).click()`,
	);
	const left = await waitFlow(
		devtools,
		sessionId,
		token,
		null,
		(now) => now.path === crash.leave.to && now.ready && !now.sameDocument,
		5_000,
	);
	if (!left || left.path !== crash.leave.to)
		return [`${what}: ended on ${left?.path ?? 'no page'}`];
	const failures = [];
	if (left.sameDocument) failures.push(`${what}: stayed in the same document`);
	if (left.adScript) failures.push(`${what}: the ad script came along`);
	if (left.adScriptActive) failures.push(`${what}: data-ad-script-active remained set`);
	return failures;
}

/** Starts Chrome with every ad host cut off. `open` proves the block before any check. */
function launchBrowser(browserPath) {
	const profile = mkdtempSync(join(tmpdir(), 'layout-check-'));
	const browser = spawn(
		browserPath,
		[
			'--headless',
			'--remote-debugging-port=0',
			`--user-data-dir=${profile}`,
			'--no-first-run',
			'--no-default-browser-check',
			'--hide-scrollbars',
			'--mute-audio',
			`--host-resolver-rules=${[
				...AD_HOSTS.map((host) => `MAP ${CANARY}.${host} 127.0.0.1`),
				...[...AD_HOSTS, ...WIRE_HOSTS].flatMap((host) => [
					`MAP ${host} ~NOTFOUND`,
					`MAP *.${host} ~NOTFOUND`,
				]),
			].join(', ')}`,
			// Ubuntu 23.10+ blocks the unprivileged user namespaces Chrome's sandbox
			// needs, so a stock CI runner cannot start it sandboxed. The pages are
			// this site's own build, served from 127.0.0.1.
			...(process.platform === 'linux' ? ['--no-sandbox'] : []),
			'about:blank',
		],
		{ stdio: ['ignore', 'ignore', 'pipe'] },
	);
	return {
		startedAt: Date.now(),
		async open(origin) {
			const socketUrl = await readLine(
				browser,
				'stderr',
				/DevTools listening on (ws:\/\/\S+)/,
				'the browser',
			);
			const devtools = await DevTools.open(socketUrl);
			this.devtools = devtools;
			const { targetId } = await devtools.send('Target.createTarget', { url: 'about:blank' });
			const { sessionId } = await devtools.send('Target.attachToTarget', {
				targetId,
				flatten: true,
			});
			this.sessionId = sessionId;
			await devtools.send('Page.enable', {}, sessionId);
			this.blocked = await blockAdRequests(devtools, sessionId, origin);
			console.log(`ok    ad hosts blocked (${this.blocked.canaries.size} test requests)`);
		},
		async close() {
			if (this.devtools) {
				await Promise.race([
					this.devtools.send('Browser.close').catch(() => {}),
					new Promise((resolve) => setTimeout(resolve, 2000)),
				]);
				this.devtools.close();
			}
			await stop(browser);
			for (let attempt = 0; attempt < 10; attempt++) {
				try {
					rmSync(profile, { recursive: true, force: true });
					break;
				} catch (error) {
					const code = error && typeof error === 'object' ? error.code : null;
					if ((code !== 'ENOTEMPTY' && code !== 'EBUSY') || attempt === 9) throw error;
					await new Promise((resolve) => setTimeout(resolve, 150 * (attempt + 1)));
				}
			}
		},
	};
}

async function main() {
	const args = process.argv.slice(2);
	const buildDir = args.find((arg) => !arg.startsWith('--'));
	if (!buildDir || !existsSync(join(buildDir, 'index.html'))) {
		console.error(
			'usage: node scripts/check-layout.mjs <build-dir> [--skip-without-browser] (run pnpm build first)',
		);
		return 2;
	}
	const browserPath = findBrowser();
	if (!browserPath) {
		if (args.includes('--skip-without-browser')) {
			console.log('layout: no Chrome or Chromium found (set CHROME_PATH); skipped');
			return 0;
		}
		console.error('layout: no Chrome or Chromium found; set CHROME_PATH');
		return 2;
	}

	const server = spawn(
		process.execPath,
		[fileURLToPath(new URL('./serve-build.mjs', import.meta.url)), buildDir, '0'],
		{
			stdio: ['ignore', 'pipe', 'pipe'],
		},
	);
	let session = null;
	let stopping = false;
	const cleanUp = () => Promise.all([session?.close(), stop(server)]);
	// Node's default action for SIGINT, SIGTERM and SIGHUP ends the process at
	// once and skips the finally block below, so an interrupted run left the
	// server and Chrome running (issue #110). Clean up first, then exit with the
	// usual 128 + signal number. Each handler runs once: a second signal of the
	// same kind, like SIGKILL, ends the process without the clean-up.
	const signals = ['SIGINT', 'SIGTERM', 'SIGHUP'];
	const onSignal = (signal) => {
		stopping = true;
		cleanUp().finally(() => process.exit(128 + constants.signals[signal]));
	};
	for (const signal of signals) process.once(signal, onSignal);
	try {
		const origin = await readLine(
			server,
			'stdout',
			/on (http:\/\/127\.0\.0\.1:\d+)/,
			'serve-build.mjs',
		);
		let blockedAds = 0;
		/** The running browser, or a new one when its time is nearly up. */
		const ready = async () => {
			if (session && Date.now() - session.startedAt < BROWSER_LIFE_MS) return session;
			await session?.close();
			// A signal can arrive during the close; its clean-up knows only the old browser.
			if (stopping) throw new SetupError('stopped');
			session = launchBrowser(browserPath);
			await session.open(origin);
			return session;
		};
		const run = async (check) => {
			const { devtools, sessionId, blocked } = await ready();
			const before = blocked.ads;
			const result = await check(devtools, sessionId);
			if (blocked.leak) throw new SetupError(`an ad request got a response: ${blocked.leak}`);
			blockedAds += blocked.ads - before;
			return result;
		};

		let failed = 0;
		for (const page of PAGES) {
			const results = await run((devtools, sessionId) =>
				checkPage(devtools, sessionId, origin, page),
			);
			for (const { name, checked, failures } of results) {
				const where = `${page.path} @${page.viewport.label}`;
				if (failures.length === 0) {
					console.log(`ok    ${where}  ${name} (${checked})`);
					continue;
				}
				failed += 1;
				console.log(`FAIL  ${where}  ${name}`);
				for (const failure of failures.slice(0, 10)) console.log(`        ${failure}`);
				if (failures.length > 10) console.log(`        and ${failures.length - 10} more`);
			}
		}
		for (const flow of FLOWS) {
			const failures = await run((devtools, sessionId) =>
				checkFlow(devtools, sessionId, origin, flow),
			);
			if (failures.length === 0) {
				console.log(`ok    ${flow.start}  ${flow.name}`);
				continue;
			}
			failed += 1;
			console.log(`FAIL  ${flow.start}  ${flow.name}`);
			for (const failure of failures) console.log(`        ${failure}`);
		}
		for (const crash of CRASH_FLOWS) {
			const failures = await run((devtools, sessionId) =>
				checkCrash(devtools, sessionId, origin, crash),
			);
			if (failures.length === 0) {
				console.log(`ok    ${crash.start}  ${crash.name}`);
				continue;
			}
			failed += 1;
			console.log(`FAIL  ${crash.start}  ${crash.name}`);
			for (const failure of failures) console.log(`        ${failure}`);
		}
		console.log(`ok    ${blockedAds} ad requests blocked, none answered`);
		const total =
			PAGES.reduce((sum, page) => sum + page.checks.length, 0) + FLOWS.length + CRASH_FLOWS.length;
		console.log(
			failed ? `layout: ${failed} of ${total} checks failed` : `layout: all ${total} checks passed`,
		);
		return failed ? 1 : 0;
	} catch (error) {
		if (!(error instanceof SetupError)) throw error;
		console.error(`layout: ${error.message}`);
		return 2;
	} finally {
		for (const signal of signals) process.off(signal, onSignal);
		await cleanUp();
	}
}

process.exitCode = await main();
