---
tags: [personal, reference]
created: 2026-10-09
updated: 2026-12-11
status: active
---

# Review guide

The single review standard for this repository. Every reviewer applies it:
people, Claude (`@claude review`, wired in
`.github/workflows/claude-code-review.yml` through the shared workflow
`brandonwie/claude-review`), Codex and any other agent. Where a general best
practice disagrees with this file, this file wins.

## What to report

Report problems a maintainer would act on:

- **Bugs** — wrong behavior, broken build or export, hydration errors,
  unhandled edge cases.
- **Security** — leaked secrets, injection through an HTML sink, unsafe
  defaults.
- **Category breaks** — anything in [Review categories](#review-categories).

Skip formatting and pure style, personal preference, speculative refactors,
restating what the diff does, and anything under
[Do not flag](#do-not-flag).

For each finding give `path:line`, the failure (input or state, then the wrong
result) and a suggested fix. Tag a priority from P1 to P5:

Start each finding with its level alone in bold, for example `**P4** title`. Do
not put the title inside the bold span: `**P4: title**` reads as blocking.

| Priority | Level                              | Meaning in this repository                                                                                                                                                                                                              |
| -------- | ---------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P1       | Critical                           | Immediate action required: the build, static export or deploy fails, or the site does not work. Security holes, leaked secrets, any data loss or corruption, and any weakening of a guard are always P1, whatever the size of the diff. |
| P2       | High                               | A major feature or service is degraded, such as a major regression in the post index, post pages, Korean routes, study pages, feeds, sitemap or page metadata.                                                                          |
| P3       | Medium                             | Limited impact: an edge case, a narrow regression, or a risk to the next change.                                                                                                                                                        |
| P4       | Low                                | Minor inconvenience or a standard request with low operational impact, such as wording or a document that disagrees with the code.                                                                                                      |
| P5       | Trivial, planning or informational | No immediate function or operational impact.                                                                                                                                                                                            |

A guard is a check that stops a bad change or a bad write, such as a step of
`.husky/pre-push` or of CI, a test, a target in `scripts/check-contrast.mjs`
or a write guard in `scripts/sync-from-3b.ts`.

Sort each valid finding by scope first, then by level. A finding is in scope
when it lies in the change that the PR claims or in its blast radius, which is
every problem that the PR caused or made worse. A finding outside both is about
a problem that was there before the PR. At every level, P1 to P5, the author
does not fix it in the PR and files a GitHub issue for it; it starts no new
review round and does not block the merge. The rules below are for findings in
scope.

P1, P2 and P3 findings block the merge. The author fixes them, pushes, and the
new head is reviewed again. A PR gets at most three review rounds: if a P1, P2
or P3 finding is still open after the third round, the author stops and asks
Brandon instead of starting a fourth. When a review of the current head shows no
P1, P2 or P3 finding, the PR is mergeable once the author has handled every
valid P4 and P5 finding as described below, even if the reviewer does not call
it ready. Never close a PR because a review did not call it ready.

P4 and P5 findings start no new review round. The author fixes each valid one in
the same PR. If such a fix is not possible in the PR, the author files a GitHub
issue that gives the reason.

Commits that hold only fixes of P4 and P5 findings from the last review round
need no new review round: that round counts for the new head. Before the merge,
whoever merges the PR checks that the changes since the reviewed head hold only
those fixes, apart from a merge of `main` without conflicts. Any other change
needs a review of the new head or, after the third round, a decision by Brandon.

If nothing meets the bar, say so in one line rather than padding the review. A
PR that is purely cosmetic (whitespace, formatter output) or entirely
generated-file churn (such as `next/src/paraglide/`) gets one sentence
confirming its scope; skip the category checklist.

## Context

brandonwie.dev is a bilingual (EN/KO) personal blog and portfolio, deployed as
static files to Cloudflare Pages. The site is a Next.js 16 App Router static
export in the `next/` workspace package (`output: 'export'`, `distDir: 'build'`,
so the output and the Pages directory is `next/build/`). The stack is React 19,
Tailwind CSS v4 through `@tailwindcss/postcss`, Paraglide-JS (compiled into
`next/src/paraglide/`), an AST markdown pipeline under `next/src/markdown/`
with Shiki and Pagefind. pnpm manages packages; deno runs only the
B3 sync, snapshot, study-source and content-hash scripts under `scripts/`.

Some inputs stay at the repository root and `next/` imports them on purpose:
the EN/KO markdown corpus under `src/content/posts/`, `src/lib/seo.ts`,
`src/lib/data/`, `src/lib/plugins/remark-toc-extract.js`, `src/app.css` (design
tokens), `messages/{en,ko}.json`, `project.inlang/` and `public/` (every
`next/public` entry is a symlink into it).

SvelteKit was retired after the 2026-09-20 cutover. A `.svelte` file, a Vite
or Svelte config, or a Svelte package reappearing in a diff is a regression.

- **Design** — V2 is text-first, in light and dark from one token set, with no
  images (`DESIGN.md`, `architecture/decisions/0002-v2-text-first-blog.md`).
  A per-post image, a hex colour in a component or decoration that imitates a
  terminal is a regression.
- **Post index** — the home page lists every post
  (`next/src/components/PostIndex.tsx`); `PostFilter.tsx` filters the rows and
  keeps the filter in the address (`?q=`, `?category=`, `?tag=`).
- **Shortcuts** — `next/src/shell/Shortcuts.tsx` turns a single key into a
  click on the control that carries that `data-hotkey`. There is no command
  palette.
- **i18n** — `messages/{en,ko}.json` hold UI strings. Korean routes live under
  `next/app/(ko)/ko/`.
- **Content** — `next/src/content/article.tsx` renders the shared EN/KO detail
  page (JSON-LD Article, hreflang, Open Graph, reading progress).
  `scripts/build-markdown.mjs` writes each post as `.md` plus `llms.txt`. RSS
  (`next/app/(en)/rss.xml/`, `next/app/(ko)/ko/rss.xml/`) and
  `next/app/sitemap.xml/` are route handlers that run once at build time.
  Markdown renders as HAST converted to React elements, not an HTML string.

## Review categories

### Next and React changes

- **N1 Static export.** Flag request-time features: cookies, Server Actions,
  request-dependent handlers, rewrites, ISR, default image optimization.
  Dynamic routes are fully enumerated with `generateStaticParams`.
- **N2 Server/Client boundary.** Components are server-first and run at build
  time. Keep `'use client'` boundaries narrow, props serializable and browser
  APIs inside client code.
- **N3 Output contract.** Preserve canonical URLs, locale alternates,
  metadata, JSON-LD, RSS and sitemap, accessibility and hydration behavior.
  Compare generated artifacts, not JSX shape.
- **N4 Content rendering.** Preserve the guarded AST, typography, Shiki,
  headings, Mermaid, reading time and safe HTML/JSON-LD serialization.
- **N5 Accessibility.** Labels, `alt`, ARIA, focus management and keyboard
  equivalents for every interactive element.
- **N6 XSS and injection.** The sinks under `next/src/components/` and
  `next/src/content/` are the JSON-LD `<script>` blocks (`article.tsx`,
  `PostIndex.tsx`), Pagefind excerpts (`PostFilter.tsx`), the theme script
  before first paint (`next/src/shell/document.tsx`) and Mermaid SVG
  (`Mermaid.tsx`). A new `dangerouslySetInnerHTML` or `innerHTML`
  use anywhere is a sink to review the same way. Injected values must be
  build-time content or the site's own schema, never user-controlled data.
- **N7 i18n integrity.** New UI strings go into BOTH `messages/en.json` and
  `messages/ko.json` (key parity) and are read through the generated Paraglide
  messages, not hardcoded.
- **N8 Tailwind v4.** Theme tokens live in `@theme {}` inside `src/app.css`
  (imported by `next/app/globals.css`). Tailwind runs through
  `next/postcss.config.mjs`; there is no `tailwind.config.*`. Colour tokens
  are `light-dark()` values in `:root`; page styles are plain classes inside
  `@layer components` under `next/app/styles/`. Two places are unlayered: the
  talk deck's `pages/talk-deck-slides.css` (the whole file), and the
  `@xyflow/react` overrides at the end of `pages/system-3b.css`, which must
  beat `@layer xyflow`. Flag v3 patterns: `@tailwind base`, a JS config.

### Markdown and content changes

- **C1 Frontmatter completeness.** Posts carry `title`, `description`, `date`,
  `updated`, `tags`, `category`, `lang` and `draft`. KO posts add
  `source_lang`, `source_slug`, `source_updated` and `translation_date`.
  `readingTime` is never set by hand:
  `next/src/markdown/reading-time.ts` computes it at build time. No field
  names an image.
- **C2 EN/KO parity.** A KO post's `source_slug` resolves to a real EN slug;
  `category` and `tags` stay consistent across the pair. `source_updated`
  names the EN version that the translation was checked against: it moves only
  with a review of the translation. `pnpm validate:dates:fix` moves it only for
  a post named with `--slug=<slug>`.
- **C3 Mermaid.** Diagrams are standard `mermaid` code fences;
  `next/src/markdown/plugins/remark-mermaid-node.ts` turns them into the client
  Mermaid component before Shiki runs.
- **C4 Blog voice.** The blog shares; it does not lecture. Flag fabricated
  debugging narratives and "here's what I'll teach you" framing. KO
  translations use natural 해요/합니다, keep technical terms in English and do
  not over-formalize.

### All changes

- **A1 Conventional Commits.** PR title is `type(scope): description`,
  lowercase, no trailing period.
- **A2 Atomic scope.** Only files tied to the claimed change; flag unrelated
  drift.

## Do not flag

- `next/src/paraglide/` is generated by Paraglide-JS. Never call it duplicated
  code or suggest editing it directly.
- A Korean page rendering EN content behind the translation notice is the
  intended fallback (`isFallback` in `next/src/content/article.tsx`), not a
  missing translation to fix in code.
- The thin root package plus the `next/` workspace package is the current
  layout. Collapsing `next/` into the root is a tracked follow-up, not a
  finding, and the root-level shared inputs above are imported on purpose.
- The index filter runs in the browser and lives in the address (`?q=`,
  `?category=`, `?tag=`), read after load. Do not suggest moving it out of the
  address or prerendering a page per category or tag.
- One share card, `public/og.png`, serves every page. Do not ask for per-post
  images.
- Prerendered HTML and the Pagefind index under `next/build/` are expected
  build artifacts, not misconfiguration.
- `deno.lock` and `pnpm-lock.yaml` coexist on purpose: deno runs the B3
  scripts, pnpm runs the app build. Not a "two package managers" mistake.

`docs`, `CLAUDE.md`, `.hermes.md`, `opencode.json`, `.claude/prompts` and
`.claude/skills` are committed symlinks into the B3 repo. A PR should not change
them; if one does, that is the finding. `AGENTS.md` is a committed file
holding only the review pointer to this file; the Codex profile is the
git-ignored `AGENTS.override.md` symlink, which must never be committed.

## Verification

CI (`.github/workflows/ci.yml`) runs lint, format check, build, type check,
date validation, the script tests (`pnpm run test:scripts`), the B3 snapshot
check and the sync tests (`deno task test`) on each PR to `main`. The pre-push
hook (`.husky/pre-push`) runs the same set except the snapshot check, plus a
`deno.lock` drift check and the layout checks in headless Chrome
(`scripts/check-layout.mjs`). The pre-commit hook
(`.husky/pre-commit`) runs lint, a format check of the staged files and date
validation. Name the gates the change needs:

| Area changed                             | Gate                                            |
| ---------------------------------------- | ----------------------------------------------- |
| Anything                                 | `pnpm run lint`, `pnpm run format:check`        |
| `next/`, shared root inputs, `messages/` | `pnpm run build`, `pnpm run check`              |
| `src/content/posts/`                     | `pnpm run validate:dates`, `pnpm run build`     |
| `src/lib/data/system-snapshot.json`      | `deno task snapshot:3b:check`                   |
| Root `package.json` dependencies         | `deno install --frozen --node-modules-dir=none` |

`build` is the Next build, then `scripts/build-markdown.mjs`, then Pagefind;
`check` runs the contrast gate (`scripts/check-contrast.mjs`), compiles
Paraglide, then runs `tsc --noEmit` in `next/`. CI and the pre-push hook run the
script tests (`scripts/audit-posts.test.ts` and `scripts/validate-dates.test.ts`,
through `pnpm run test:scripts`) and the sync tests
(`scripts/sync-from-3b.test.ts`). A change to `scripts/audit-posts.ts`,
`scripts/validate-dates.ts` or `scripts/sync-from-3b.ts` runs the command in the
header of its `.test.ts` file.
