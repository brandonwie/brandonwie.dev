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
 *   node scripts/check-layout.mjs <build-dir> [--skip-without-browser]
 *
 * The browser is CHROME_PATH, else Google Chrome or Chromium where they
 * usually install. Exit 0: every check passed, or no browser was found and
 * --skip-without-browser was given. Exit 1: a check failed. Exit 2: the setup
 * failed (no build, no browser, a page that did not load).
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { constants, tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const DESKTOP = { width: 1280, height: 900, label: '1280' };
const PHONE = { width: 375, height: 812, label: '375' };
const WAIT_MS = 30_000;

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
	for (const [name, run] of page.checks) {
		const { checked, failures } = await evaluate(devtools, sessionId, `(${run})()`);
		results.push({
			name,
			checked,
			failures: checked === 0 && failures.length === 0 ? ['found nothing to measure'] : failures,
		});
	}
	return results;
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

	const profile = mkdtempSync(join(tmpdir(), 'layout-check-'));
	const server = spawn(
		process.execPath,
		[fileURLToPath(new URL('./serve-build.mjs', import.meta.url)), buildDir, '0'],
		{
			stdio: ['ignore', 'pipe', 'pipe'],
		},
	);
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
			// Ubuntu 23.10+ blocks the unprivileged user namespaces Chrome's sandbox
			// needs, so a stock CI runner cannot start it sandboxed. The pages are
			// this site's own build, served from 127.0.0.1.
			...(process.platform === 'linux' ? ['--no-sandbox'] : []),
			'about:blank',
		],
		{ stdio: ['ignore', 'ignore', 'pipe'] },
	);
	let devtools;
	const cleanUp = async () => {
		devtools?.close();
		await Promise.all([stop(browser), stop(server)]);
		rmSync(profile, { recursive: true, force: true });
	};
	// Node's default action for SIGINT, SIGTERM and SIGHUP ends the process at
	// once and skips the finally block below, so an interrupted run left the
	// server and Chrome running (issue #110). Clean up first, then exit with the
	// usual 128 + signal number. Each handler runs once: a second signal of the
	// same kind, like SIGKILL, ends the process without the clean-up.
	const signals = ['SIGINT', 'SIGTERM', 'SIGHUP'];
	const onSignal = (signal) => {
		cleanUp().finally(() => process.exit(128 + constants.signals[signal]));
	};
	for (const signal of signals) process.once(signal, onSignal);
	try {
		const [origin, socketUrl] = await Promise.all([
			readLine(server, 'stdout', /on (http:\/\/127\.0\.0\.1:\d+)/, 'serve-build.mjs'),
			readLine(browser, 'stderr', /DevTools listening on (ws:\/\/\S+)/, 'the browser'),
		]);
		devtools = await DevTools.open(socketUrl);
		const { targetId } = await devtools.send('Target.createTarget', { url: 'about:blank' });
		const { sessionId } = await devtools.send('Target.attachToTarget', { targetId, flatten: true });
		await devtools.send('Page.enable', {}, sessionId);

		let failed = 0;
		for (const page of PAGES) {
			for (const { name, checked, failures } of await checkPage(
				devtools,
				sessionId,
				origin,
				page,
			)) {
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
		const total = PAGES.reduce((sum, page) => sum + page.checks.length, 0);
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
