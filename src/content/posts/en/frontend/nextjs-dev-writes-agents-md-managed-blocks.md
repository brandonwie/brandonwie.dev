---
title: 'Next.js 16.5 `next dev` Writes Managed Blocks Into AGENTS.md'
description: >-
  Since Next.js 16.5, `next dev` syncs managed agent blocks into AGENTS.md on
  every start, and two of the three are on by default. Each has its own switch,
  and next-env.d.ts needs a separate fix.
date: 2026-12-10T00:00:00.000Z
updated: '2026-12-17'
tags:
  - frontend
  - nextjs
  - git
  - ai-agents
  - developer-experience
  - transferable
category: frontend
draft: false
lang: en
expanded: true
references:
  - url: 'https://nextjs.org/docs/app/api-reference/config/next-config-js/agentRules'
    title: 'next.config.js Options: agentRules'
    type: official
  - url: >-
      https://nextjs.org/docs/app/api-reference/config/next-config-js/agentUpgrade
    title: 'next.config.js Options: agentUpgrade'
    type: official
  - url: 'https://nextjs.org/docs/app/api-reference/config/typescript'
    title: 'Configuration: TypeScript'
    type: official
source_content_hash: 77bb8701e2e0f77748b5ef2351893aa0255d34a0c925f3a7ce42fe97a68581a0
---

After a bump from Next.js 16.4.6 to 16.5.1, the first `next dev` in a team repository printed one new line and left a new file in the app folder. The file was `AGENTS.md`, an instruction file for AI coding agents. Nobody had asked for it, it was not tracked, and it was not ignored.

This post covers where that file comes from, why deleting it does not stick, and the two config switches that stop it. It also covers a second file that `next dev` changes on the same run, `next-env.d.ts`, which the switches do not cover.

**Checked on Next.js 16.5.1, 2026-12-10.** The throwaway-repository reproduction below is a separate check, run on 2026-12-17. Earlier 16.x releases were not checked. This area changes quickly, so check the version history on the docs pages linked below against the version you run.

## What showed up after the upgrade

The dev server printed this line on startup:

```text
Generated upgrade instructions in AGENTS.md. Set `experimental.agentUpgrade: false` in next.config to disable.
```

The config already set `agentRules: false`, so the file was a surprise. In a repository that a team shares, an untracked file like this means every developer who starts the dev server gets a dirty tree, and the next `git add -A` commits it. In the same setup, `next build` on a clean tree did not create the file.

A separate reproduction on 2026-12-17 shows the effect in isolation. It used a throwaway Git repository with a minimal App Router app on Next.js 16.5.1. The committed config sets only `agentRules: false`, and `next-env.d.ts` is tracked. After one `next dev` start and stop:

```text
$ git status --porcelain
 M next-env.d.ts
?? AGENTS.md
```

So one dev-server start changed two files. `AGENTS.md` comes first; `next-env.d.ts` has its own section further down.

## Three generators share one file

In 16.5.1, three config options can each write a block into `AGENTS.md` in the folder that `next dev` runs on. Each block sits between its own HTML comment markers, so Next.js can update or remove one block and leave the rest of the file alone.

| Option | Default | Block marker | Added in |
| --- | --- | --- | --- |
| `agentRules` | on | `nextjs-agent-rules` | 16.3.0 |
| `experimental.agentUpgrade` | `'security'` (on) | `nextjs-agent-upgrade` | 16.4.0 |
| `experimental.agentFeedback` | off | `nextjs-agent-feedback` | 16.4.0 |

The options work independently. The agentRules page says so directly, and it names the full set of switches: "To prevent next dev from creating any managed blocks, also set experimental.agentUpgrade: false and leave experimental.agentFeedback disabled."

This explains the surprise: `agentRules: false` stopped the documentation-rules block, which points agents at docs bundled with the installed version. It did nothing to the upgrade block, which belongs to `experimental.agentUpgrade`. That option defaults to the `'security'` policy, which the docs describe as: "Checks stable installations for security advisories and recommends a safe upgrade when one is available."

The timing also lines up with the docs. `agentUpgrade` dates to 16.4.0, and the version history for 16.5.0 reads: "next dev synchronizes the managed upgrade block on every startup." In this case the file first appeared after the 16.5.1 bump, with no config change, so the minor release by itself started the writes.

The upgrade block that appeared is short:

```markdown
<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
```

## Why deleting the block does not stick

Deleting `AGENTS.md`, or the block inside it, only lasts until the next start. The rules block states this about itself: "Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean."

The 2026-12-17 reproduction shows the same for the upgrade block. After `rm AGENTS.md` and one more `next dev` start, `git status --porcelain` again listed `?? AGENTS.md`. Only the config switch stops the write.

There is a second effect for teams whose coding agents run the dev server or the build. With reminders on, the agentUpgrade docs say: "When a coding agent runs next dev or next build, the first eligible reminder stops the command with instructions to report the upgrade." Retrying the same command promptly lets it continue, with a warning. An agent that runs `next build` as a verification step can therefore stop partway on the first eligible reminder.

## The second change: `next-env.d.ts`

`next-env.d.ts` is the TypeScript declaration file Next.js keeps in the project root. A tracked copy written by `next build` or `next typegen` imports route types from `.next/types`. After `next dev`, the same file points into `.next/dev`:

```diff
 /// <reference types="next" />
 /// <reference types="next/image-types/global" />
-import "./.next/types/routes.d.ts";
-import "./.next/types/root-params.d.ts";
+import "./.next/dev/types/routes.d.ts";
+import "./.next/dev/types/root-params.d.ts";
```

Observed in the installed 16.5.1 package: in the dev-server phase, the config loader sets `distDir` to a `dev` subfolder of the normal output folder, and the writer for `next-env.d.ts` builds the import paths from that `distDir`. None of the agent switches touch this file.

## Turning the generators off

With all three switches in view, the fix is two lines in the config: turn off both default generators, and leave the third one unset.

```js
// next.config.js
/** @type {import('next').NextConfig} */
const nextConfig = {
  // Stops the documentation-rules block in AGENTS.md.
  agentRules: false,
  // Stops the upgrade block and the upgrade reminders.
  experimental: { agentUpgrade: false },
  // experimental.agentFeedback is off by default: leave it unset.
};

module.exports = nextConfig;
```

Setting an option to `false` also cleans up. On the next `next dev`, Next.js removes the block that option owns. The agentRules page adds: "If the file contained only the managed block, Next.js deletes the file instead of leaving it empty." So one dev-server start after the change removes the file that an earlier start created.

In the 2026-12-17 reproduction, the next start printed the removal:

```text
✓ Removed upgrade instructions from AGENTS.md because `experimental.agentUpgrade` is disabled.
```

And `git status` afterwards no longer listed `AGENTS.md`:

```text
$ git status --porcelain
 M next-env.d.ts
```

`agentUpgrade: false` turns off the reminders too. The option also accepts `'security'`, `'latest'` and `'experimental-future'`. In the docs' words: "The option does not upgrade the app automatically." It only controls the reminders and the default policy for `next upgrade --agent`.

A quick check after the config change, and after any future Next.js bump:

```bash
npm run dev               # wait for "Ready", then stop the server
git status --porcelain    # expect no AGENTS.md
```

## Keeping `next-env.d.ts` out of Git

That leaves the one line still in the status output. The TypeScript configuration page treats the file as generated: "Add it to .gitignore. If your project already tracks the file, remove it from Git."

```bash
echo "next-env.d.ts" >> .gitignore
git rm --cached next-env.d.ts
git add .gitignore
git commit -m "Stop tracking next-env.d.ts"
```

`git rm --cached` removes the file from the index and keeps the local copy, so the editor still sees it. The commit runs without a path list on purpose: `git commit <paths>` stages those paths from the working tree, so listing `next-env.d.ts` there adds the file back.

A fresh CI checkout no longer has the file. Per the same docs page, `next dev`, `next build` and `next typegen` regenerate it. A type-check job that runs neither the dev server nor the build needs `next typegen` first:

```yaml
# a GitHub Actions job, after checkout and Node setup
- run: npm ci
- run: npx next typegen
- run: npx tsc --noEmit
```

`next typegen` writes the `.next/types` form of `next-env.d.ts` along with the route types it imports. While a team still tracks the file, `git restore next-env.d.ts` after a dev run puts the committed version back.

## What was checked in the installed package

A few claims here come from reading the installed 16.5.1 package rather than the public docs. The agentRules page itself names the file to look at: `node_modules/next/dist/server/lib/generate-agent-files.js`.

- The target is `AGENTS.md` only. In 16.5.1, every write and removal in that module joins the project folder with the name `AGENTS.md`. No other agent file name appears there. If a comment in your config says the rules block lands in a different agent file, it does not match 16.5.1.
- The writes sit in the dev-server start path. The "Generated upgrade instructions" message comes from the dev server's startup code. This matches the observation that `next build` on a clean tree created no file. The reminders themselves can still appear in both commands.
- For the `.next/dev` path, the config loader adds the `dev` subfolder to `distDir` in the dev-server phase, and `next-env.d.ts` is written from that value.

These are observations of one installed version, not documented guarantees.

## When to keep the blocks on

Turning everything off is not the right call for every project. If you want agents to get the docs pointer that matches your installed version, keep `agentRules` on and commit the block; its own text says committing it keeps the tree clean. And if your team has no other source of Next.js security advisories, the default `'security'` policy is that source. Turning it off removes the reminder, so some other advisory check has to take its place.

The switches fit best where agent instruction files are written by hand, where no generated file may appear in the tree, or where coding agents run `next dev` or `next build` and a reminder must not stop them.

## Takeaway

In Next.js 16.5.1, `AGENTS.md` can hold up to three managed blocks, and each block has its own switch. `agentRules: false` alone leaves the default upgrade block in place. Setting both `agentRules` and `experimental.agentUpgrade` to `false` stops the writes and removes the file on the next start. `next-env.d.ts` is a separate issue, and the docs answer it by keeping the file out of Git. A minor release started all of this here, so running `next dev` once after each bump and reading `git status` is a cheap check.

## References

- [next.config.js Options: agentRules](https://nextjs.org/docs/app/api-reference/config/next-config-js/agentRules): the rules block, cleanup on `false`, and how the three options relate.
- [next.config.js Options: agentUpgrade](https://nextjs.org/docs/app/api-reference/config/next-config-js/agentUpgrade): policies, reminder behavior for coding agents, and the 16.5.0 sync-on-startup change.
- [Configuration: TypeScript](https://nextjs.org/docs/app/api-reference/config/typescript): how `next-env.d.ts` is generated and the advice to keep it out of Git.
