/**
 * End-to-end guard for the one-way contract (brandonwie/brandonwie.dev#76):
 * the sync reads a 3B checkout and writes posts in the blog checkout only.
 * No mode may change a byte under the 3B root.
 *
 * The test builds a throwaway 3B root and blog root in a temp dir, runs the
 * real script as a subprocess with the same permissions `pnpm sync` grants
 * (write access to the blog's src/content/posts only), and compares the 3B
 * tree before and after.
 *
 * The symlink tests cover the layouts where the Deno write grant alone is not
 * enough: Deno checks the pathname and follows a symlink below the posts root.
 *
 * Run: deno task test (deno.json), which the pre-push hook and CI also run.
 */
import { assert, assertEquals } from 'https://deno.land/std@0.220.0/assert/mod.ts';
import { walk } from 'https://deno.land/std@0.220.0/fs/walk.ts';
import { dirname, fromFileUrl, join } from 'https://deno.land/std@0.220.0/path/mod.ts';

const SCRIPTS_DIR = dirname(fromFileUrl(import.meta.url));
const SCRIPT = join(SCRIPTS_DIR, 'sync-from-3b.ts');
const G1_LIB = join(SCRIPTS_DIR, 'lib', 'g1.ts');
const HASH_SCRIPT = join(SCRIPTS_DIR, 'compute-content-hash.ts');

let cachedDenoDir: string | null = null;
async function getDenoDir(): Promise<string> {
	if (cachedDenoDir !== null) return cachedDenoDir;
	const fromEnv = Deno.env.get('DENO_DIR');
	if (fromEnv) {
		cachedDenoDir = fromEnv;
		return fromEnv;
	}
	const out = await new Deno.Command(Deno.execPath(), {
		args: ['info', '--json'],
		stdout: 'piped',
		stderr: 'piped',
	}).output();
	const parsed = JSON.parse(new TextDecoder().decode(out.stdout)) as { denoDir?: string };
	cachedDenoDir = parsed.denoDir ?? '';
	return cachedDenoDir;
}

/** Build a clean env without HOME so unset-HOME paths are verified for real. */
async function envWithoutHome(extra: Record<string, string> = {}): Promise<Record<string, string>> {
	const env: Record<string, string> = {};
	const path = Deno.env.get('PATH');
	if (path) env.PATH = path;
	const denoDir = await getDenoDir();
	if (denoDir) env.DENO_DIR = denoDir;
	return { ...env, ...extra };
}

// A publishable note in the shape of a real knowledge entry, legacy state
// fields included: the sync must leave them exactly as written.
const NOTE = `---
tags: [devops, transferable]
created: 2026-05-24
updated: 2026-05-24
status: completed
references:
  - url: "https://example.com/docs"
    type: official
    title: "Example docs"
blog:
  publishable: true
  ready: true
  published_at: null
  last_synced: null
  exclude_reason: null
  needs_resync: true
---

# Sample Note

A one-line description of the sample note.

## Details

Body text.
`;

async function snapshot(root: string): Promise<Record<string, string>> {
	const files: Record<string, string> = {};
	for await (const entry of walk(root, { includeDirs: false })) {
		files[entry.path] = await Deno.readTextFile(entry.path);
	}
	return files;
}

async function runSync(
	threeB: string,
	blog: string,
	args: string[],
	opts: {
		cwd?: string;
		env?: Record<string, string>;
		clearEnv?: boolean;
		scriptPath?: string;
	} = {},
) {
	const out = await new Deno.Command(Deno.execPath(), {
		args: [
			'run',
			'--no-prompt',
			'--allow-read',
			'--allow-write=src/content/posts',
			'--allow-env',
			opts.scriptPath ?? SCRIPT,
			...args,
		],
		cwd: opts.cwd ?? blog,
		clearEnv: opts.clearEnv ?? false,
		env: opts.env ?? { B3_PATH: threeB, BLOG_ROOT: blog },
		stdout: 'piped',
		stderr: 'piped',
	}).output();
	const text = new TextDecoder().decode(out.stdout) + new TextDecoder().decode(out.stderr);
	return { code: out.code, text };
}

Deno.test('sync and --check never change the 3B checkout', async () => {
	const tmp = await Deno.makeTempDir({ prefix: 'sync-one-way-' });
	try {
		const threeB = join(tmp, 'b3');
		const blog = join(tmp, 'blog');
		const notePath = join(threeB, 'knowledge', 'devops', 'sample-note.md');
		const postPath = join(blog, 'src', 'content', 'posts', 'en', 'devops', 'sample-note.md');
		await Deno.mkdir(dirname(notePath), { recursive: true });
		await Deno.mkdir(join(blog, 'src', 'content', 'posts'), { recursive: true });
		await Deno.writeTextFile(notePath, NOTE);

		// First sync: the post appears in the blog; the 3B tree is unchanged.
		const before = await snapshot(threeB);
		const synced = await runSync(threeB, blog, ['--allow-missing-terms']);
		assertEquals(synced.code, 0, synced.text);
		const post = await Deno.readTextFile(postPath);
		assert(/^source_content_hash: /m.test(post), 'post carries the source hash');
		assertEquals(await snapshot(threeB), before);

		// The author expands the post and the note later gains content. The hash
		// check reports the post as behind, from blog-side state alone.
		await Deno.writeTextFile(postPath, post.replace(/^lang: en$/m, 'lang: en\nexpanded: true'));
		await Deno.writeTextFile(notePath, NOTE + '\nA new paragraph.\n');
		const changed = await snapshot(threeB);
		const check = await runSync(threeB, blog, ['--check']);
		assertEquals(check.code, 1, check.text);
		assert(check.text.includes('HASH MISMATCH: devops/sample-note.md'), check.text);

		// A re-sync protects the expanded post and still leaves 3B untouched.
		const resynced = await runSync(threeB, blog, ['--allow-missing-terms']);
		assertEquals(resynced.code, 0, resynced.text);
		assertEquals(await snapshot(threeB), changed);
	} finally {
		await Deno.remove(tmp, { recursive: true });
	}
});

Deno.test('the removed --reconcile mode is refused and writes nothing', async () => {
	const tmp = await Deno.makeTempDir({ prefix: 'sync-one-way-' });
	try {
		const threeB = join(tmp, 'b3');
		const blog = join(tmp, 'blog');
		const notePath = join(threeB, 'knowledge', 'devops', 'sample-note.md');
		await Deno.mkdir(dirname(notePath), { recursive: true });
		await Deno.mkdir(join(blog, 'src', 'content', 'posts'), { recursive: true });
		await Deno.writeTextFile(notePath, NOTE);

		const before = await snapshot(threeB);
		const run = await runSync(threeB, blog, ['--reconcile']);
		assertEquals(run.code, 1, run.text);
		assert(run.text.includes('--reconcile was removed'), run.text);
		assertEquals(await snapshot(threeB), before);
		assertEquals(await snapshot(blog), {});
	} finally {
		await Deno.remove(tmp, { recursive: true });
	}
});

// --- Symlink layouts (PR 77 review, round 1) ---------------------------------
// Each test plants a symlink under the posts root that leads out of the posts
// tree, runs the real script with the production write grant, and requires a
// refusal (exit 1, "refused to write") and a byte-identical tree on the far
// side of the link.

/** A temp 3B root with one publishable note, and a blog root with an empty posts tree. */
async function fixture() {
	const tmp = await Deno.makeTempDir({ prefix: 'sync-one-way-' });
	const threeB = join(tmp, 'b3');
	const blog = join(tmp, 'blog');
	const notePath = join(threeB, 'knowledge', 'devops', 'sample-note.md');
	const posts = join(blog, 'src', 'content', 'posts');
	await Deno.mkdir(dirname(notePath), { recursive: true });
	await Deno.mkdir(posts, { recursive: true });
	await Deno.writeTextFile(notePath, NOTE);
	return { tmp, threeB, blog, notePath, posts };
}

function assertRefused(run: { code: number; text: string }) {
	assertEquals(run.code, 1, run.text);
	assert(run.text.includes('refused to write'), run.text);
	assert(!run.text.includes('Synced:'), run.text);
}

Deno.test('sync refuses a post file that is a symlink into 3B', async () => {
	const f = await fixture();
	try {
		const postDir = join(f.posts, 'en', 'devops');
		await Deno.mkdir(postDir, { recursive: true });
		await Deno.symlink(f.notePath, join(postDir, 'sample-note.md'));

		const before = await snapshot(f.threeB);
		assertRefused(await runSync(f.threeB, f.blog, ['--allow-missing-terms']));
		assertEquals(await snapshot(f.threeB), before);
	} finally {
		await Deno.remove(f.tmp, { recursive: true });
	}
});

Deno.test('sync refuses a posts/en directory that is a symlink into 3B', async () => {
	const f = await fixture();
	try {
		await Deno.symlink(join(f.threeB, 'knowledge'), join(f.posts, 'en'));

		const before = await snapshot(f.threeB);
		assertRefused(await runSync(f.threeB, f.blog, ['--allow-missing-terms']));
		assertEquals(await snapshot(f.threeB), before);
	} finally {
		await Deno.remove(f.tmp, { recursive: true });
	}
});

Deno.test('sync refuses a posts root that resolves into 3B', async () => {
	const f = await fixture();
	try {
		// The posts root itself is a link to a folder inside the 3B checkout, so
		// the real destination overlaps 3B although no component below it is a link.
		const inside = join(f.threeB, 'personal', 'posts');
		await Deno.mkdir(inside, { recursive: true });
		await Deno.remove(f.posts);
		await Deno.symlink(inside, f.posts);

		const before = await snapshot(f.threeB);
		assertRefused(await runSync(f.threeB, f.blog, ['--allow-missing-terms']));
		assertEquals(await snapshot(f.threeB), before);
	} finally {
		await Deno.remove(f.tmp, { recursive: true });
	}
});

Deno.test('--rehash refuses a post file that is a symlink out of the posts tree', async () => {
	const f = await fixture();
	try {
		// An expanded post with a stale hash, stored outside the posts tree and
		// linked into it. --rehash would rewrite its hash line through the link.
		const outside = join(f.tmp, 'outside');
		const linked = join(outside, 'sample-note.md');
		await Deno.mkdir(outside, { recursive: true });
		await Deno.writeTextFile(
			linked,
			`---\ntitle: 'Sample Note'\nlang: en\nexpanded: true\nsource_content_hash: ${'0'.repeat(64)}\n---\n\nExpanded body.\n`,
		);
		const postDir = join(f.posts, 'en', 'devops');
		await Deno.mkdir(postDir, { recursive: true });
		await Deno.symlink(linked, join(postDir, 'sample-note.md'));
		const allow = join(f.tmp, 'allow.txt');
		await Deno.writeTextFile(allow, 'devops/sample-note.md\n');

		const beforeOutside = await snapshot(outside);
		const beforeThreeB = await snapshot(f.threeB);
		const run = await runSync(f.threeB, f.blog, ['--rehash', `--allow=${allow}`]);
		assertEquals(run.code, 1, run.text);
		assert(run.text.includes('refused to write'), run.text);
		assertEquals(await snapshot(outside), beforeOutside);
		assertEquals(await snapshot(f.threeB), beforeThreeB);
	} finally {
		await Deno.remove(f.tmp, { recursive: true });
	}
});

Deno.test(
	'sync replaces a post that is a hard link to a 3B note and leaves the note alone',
	async () => {
		// PR 77 review, round 2. A hard link is a regular file, so the symlink checks
		// accept it; a truncating write through it would rewrite the 3B note.
		const f = await fixture();
		try {
			const postDir = join(f.posts, 'en', 'devops');
			const postPath = join(postDir, 'sample-note.md');
			await Deno.mkdir(postDir, { recursive: true });
			await Deno.link(f.notePath, postPath);
			assertEquals((await Deno.stat(f.notePath)).nlink, 2, 'the fixture is a hard link');

			const before = await snapshot(f.threeB);
			const run = await runSync(f.threeB, f.blog, ['--allow-missing-terms']);
			assertEquals(await snapshot(f.threeB), before, run.text);

			// The sync wrote the post as a new file: the two names no longer share bytes.
			assertEquals(run.code, 0, run.text);
			assertEquals((await Deno.stat(f.notePath)).nlink, 1);
			const post = await Deno.readTextFile(postPath);
			assert(/^source_content_hash: /m.test(post), 'the post is the synced post');
			// No temp file is left beside the post.
			const names = [];
			for await (const e of Deno.readDir(postDir)) names.push(e.name);
			assertEquals(names, ['sample-note.md']);
		} finally {
			await Deno.remove(f.tmp, { recursive: true });
		}
	},
);

Deno.test('sync keeps the permission bits of a post it replaces', async () => {
	// Issue 78: the replacement is a new file, so without a chmod it took the
	// default mode under the umask and widened a 0600 post to 0644.
	const f = await fixture();
	try {
		const postDir = join(f.posts, 'en', 'devops');
		const postPath = join(postDir, 'sample-note.md');
		await Deno.mkdir(postDir, { recursive: true });
		await Deno.writeTextFile(postPath, "---\ntitle: 'Old'\nlang: en\n---\n\nOld body.\n");
		await Deno.chmod(postPath, 0o600);

		const run = await runSync(f.threeB, f.blog, ['--allow-missing-terms']);
		assertEquals(run.code, 0, run.text);
		const post = await Deno.readTextFile(postPath);
		assert(/^source_content_hash: /m.test(post), 'the sync replaced the post');
		assertEquals((await Deno.stat(postPath)).mode! & 0o777, 0o600);
		const names = [];
		for await (const e of Deno.readDir(postDir)) names.push(e.name);
		assertEquals(names, ['sample-note.md']);
	} finally {
		await Deno.remove(f.tmp, { recursive: true });
	}
});

// --- Cloud / portability path resolution & write-cwd guard -------------------

/** Create a standalone temp repo layout with copied scripts and a sibling b3/. */
async function portableFixture() {
	const tmp = await Deno.makeTempDir({ prefix: 'sync-portable-' });
	const threeB = join(tmp, 'b3');
	const blog = join(tmp, 'brandonwie.dev');
	const fakeHome = join(tmp, 'fake-home');
	const notePath = join(threeB, 'knowledge', 'devops', 'sample-note.md');
	const posts = join(blog, 'src', 'content', 'posts');
	const scriptsDir = join(blog, 'scripts');
	const libDir = join(scriptsDir, 'lib');
	await Deno.mkdir(dirname(notePath), { recursive: true });
	await Deno.mkdir(posts, { recursive: true });
	await Deno.mkdir(libDir, { recursive: true });
	await Deno.mkdir(fakeHome, { recursive: true });
	await Deno.writeTextFile(notePath, NOTE);
	await Deno.copyFile(SCRIPT, join(scriptsDir, 'sync-from-3b.ts'));
	await Deno.copyFile(G1_LIB, join(libDir, 'g1.ts'));
	await Deno.copyFile(HASH_SCRIPT, join(scriptsDir, 'compute-content-hash.ts'));
	return {
		tmp,
		threeB,
		blog,
		fakeHome,
		notePath,
		posts,
		syncScript: join(scriptsDir, 'sync-from-3b.ts'),
		hashScript: join(scriptsDir, 'compute-content-hash.ts'),
	};
}

Deno.test(
	'sync defaults BLOG_ROOT to repo root and auto-discovers sibling ../b3 when HOME lacks ~/.b3',
	async () => {
		const f = await portableFixture();
		try {
			const env = await envWithoutHome({ HOME: f.fakeHome });
			const run = await runSync(f.threeB, f.blog, ['--allow-missing-terms'], {
				cwd: f.blog,
				clearEnv: true,
				env,
				scriptPath: f.syncScript,
			});
			assertEquals(run.code, 0, run.text);
			const postPath = join(f.posts, 'en', 'devops', 'sample-note.md');
			const post = await Deno.readTextFile(postPath);
			assert(/^source_content_hash: /m.test(post), 'post synced via repo-root + sibling b3');
		} finally {
			await Deno.remove(f.tmp, { recursive: true });
		}
	},
);

Deno.test('sync succeeds with unset HOME when B3_PATH is set or sibling ../b3 exists', async () => {
	const f = await portableFixture();
	try {
		// 1. Unset HOME + sibling ../b3 + unset BLOG_ROOT
		const siblingRun = await runSync(f.threeB, f.blog, ['--dry-run'], {
			cwd: f.blog,
			clearEnv: true,
			env: await envWithoutHome(),
			scriptPath: f.syncScript,
		});
		assertEquals(siblingRun.code, 0, siblingRun.text);
		assert(siblingRun.text.includes('Would sync: devops/sample-note.md'), siblingRun.text);

		// 2. Unset HOME + explicit B3_PATH + explicit BLOG_ROOT
		const explicitRun = await runSync(f.threeB, f.blog, ['--allow-missing-terms'], {
			cwd: f.blog,
			clearEnv: true,
			env: await envWithoutHome({ B3_PATH: f.threeB, BLOG_ROOT: f.blog }),
		});
		assertEquals(explicitRun.code, 0, explicitRun.text);
		const postPath = join(f.posts, 'en', 'devops', 'sample-note.md');
		assert(/^source_content_hash: /m.test(await Deno.readTextFile(postPath)));
	} finally {
		await Deno.remove(f.tmp, { recursive: true });
	}
});

Deno.test(
	'write modes fail fast when BLOG_ROOT differs from Deno.cwd() while read-only modes still run',
	async () => {
		const f = await fixture();
		const otherCwd = join(f.tmp, 'elsewhere');
		await Deno.mkdir(otherCwd, { recursive: true });
		try {
			// Apply sync from wrong cwd must fail fast without hanging or writing
			const syncRun = await runSync(f.threeB, f.blog, ['--allow-missing-terms'], {
				cwd: otherCwd,
			});
			assertEquals(syncRun.code, 1, syncRun.text);
			assert(syncRun.text.includes('does not match the current working directory'), syncRun.text);
			assertEquals(await snapshot(f.blog), {});

			// Apply --rehash from wrong cwd must fail fast too
			const allow = join(f.tmp, 'allow.txt');
			await Deno.writeTextFile(allow, 'devops/sample-note.md\n');
			const rehashRun = await runSync(f.threeB, f.blog, ['--rehash', `--allow=${allow}`], {
				cwd: otherCwd,
			});
			assertEquals(rehashRun.code, 1, rehashRun.text);
			assert(
				rehashRun.text.includes('does not match the current working directory'),
				rehashRun.text,
			);

			// Read-only --dry-run and --check still succeed from another cwd
			const dryRun = await runSync(f.threeB, f.blog, ['--dry-run'], { cwd: otherCwd });
			assertEquals(dryRun.code, 0, dryRun.text);
			assert(dryRun.text.includes('Would sync: devops/sample-note.md'), dryRun.text);

			const checkRun = await runSync(f.threeB, f.blog, ['--check'], { cwd: otherCwd });
			assertEquals(checkRun.code, 0, checkRun.text);
		} finally {
			await Deno.remove(f.tmp, { recursive: true });
		}
	},
);

Deno.test(
	'compute-content-hash supports --path without HOME/B3_PATH and --slug via sibling ../b3',
	async () => {
		const f = await portableFixture();
		try {
			const cleanEnv = await envWithoutHome();

			// --path works with neither HOME nor B3_PATH set
			const byPath = await new Deno.Command(Deno.execPath(), {
				args: [
					'run',
					'--no-prompt',
					'--allow-read',
					'--allow-env',
					HASH_SCRIPT,
					`--path=${f.notePath}`,
				],
				clearEnv: true,
				env: cleanEnv,
				stdout: 'piped',
				stderr: 'piped',
			}).output();
			const pathOut = new TextDecoder().decode(byPath.stdout).trim();
			const pathErr = new TextDecoder().decode(byPath.stderr);
			assertEquals(byPath.code, 0, pathErr);
			assert(/^[0-9a-f]{64}$/.test(pathOut), `expected 64-char hex hash, got: ${pathOut}`);

			// --slug auto-discovers sibling ../b3 with unset HOME and no B3_PATH
			const bySlug = await new Deno.Command(Deno.execPath(), {
				args: [
					'run',
					'--no-prompt',
					'--allow-read',
					'--allow-env',
					f.hashScript,
					'--slug=sample-note',
				],
				cwd: f.blog,
				clearEnv: true,
				env: cleanEnv,
				stdout: 'piped',
				stderr: 'piped',
			}).output();
			const slugOut = new TextDecoder().decode(bySlug.stdout).trim();
			const slugErr = new TextDecoder().decode(bySlug.stderr);
			assertEquals(bySlug.code, 0, slugErr);
			assertEquals(slugOut, pathOut, 'hash from --slug matches --path');
		} finally {
			await Deno.remove(f.tmp, { recursive: true });
		}
	},
);
