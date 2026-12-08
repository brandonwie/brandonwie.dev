# brandonwie.dev Feature Map

User-POV map of routes, key modules, architectural invariants, and verification commands.

## Routes (English & Korean Twins)

| User capability                            | EN route                                                           | KO route                      | Primary implementation                                                                              |
| ------------------------------------------ | ------------------------------------------------------------------ | ----------------------------- | --------------------------------------------------------------------------------------------------- |
| Post index, filter & Pagefind search       | `/`                                                                | `/ko`                         | `next/app/(en)/page.tsx`, `next/src/components/PostIndex.tsx`, `next/src/components/PostFilter.tsx` |
| Post detail, TOC, Giscus, Markdown twin    | `/posts/[slug]` (+ `.md`)                                          | `/ko/posts/[slug]` (+ `.md`)  | `next/src/content/article.tsx`, `scripts/build-markdown.mjs`                                        |
| AI Wire (48h client-fetched spiral + list) | `/wire`                                                            | `/ko/wire`                    | `next/src/components/wire/WirePage.tsx`, `next/src/wire/`                                           |
| Study hub & interactive visualizers        | `/study`, `/study/dsa-{i,ii,iii,iv}`, `/study/aws-ai-practitioner` | `/ko/study`, `/ko/study/*`    | `next/src/study/`, `next/src/components/study/`                                                     |
| System overview & B3 architecture graph    | `/system`, `/system/b3`                                            | `/ko/system`, `/ko/system/b3` | `next/src/components/System3bFlow.tsx`, `next/src/graph/system3b-graph.ts`                          |
| About, Projects & Contact                  | `/about`                                                           | `/ko/about`                   | `next/app/(en)/about/page.tsx`, `src/lib/data/`                                                     |
| Feed directory & RSS feeds                 | `/feed`, `/rss.xml`                                                | `/ko/feed`, `/ko/rss.xml`     | `next/src/content/`, `next/app/(en)/rss.xml/route.ts`                                               |
| Career talk slide deck (EN-only)           | `/talks/my-career`                                                 | —                             | `next/src/deck/`, `next/src/components/deck/`                                                       |
| Sitemap & LLM index                        | `/sitemap.xml`, `/llms.txt`                                        | —                             | `next/app/sitemap.xml/route.ts`, `scripts/build-markdown.mjs`                                       |

## Enforced Architectural Invariants

1. **Server-first App Router (`server-first-routes`):** `next/app/**/page.tsx` and
   `next/app/**/layout.tsx` remain React Server Components (no `'use client'`; push client
   directives to leaf components).
2. **AI Wire isolation (`wire-isolation`, ADR 0003):** Only `next/src/wire/`,
   `next/src/components/wire/`, `next/app/(en)/wire/`, and `next/app/(ko)/ko/wire/` may import
   `@/wire/*`, `@/components/wire/*`, or `wire.css`.
3. **Shrinking ratchets (`scripts/guardrails-baseline.json`):** New raw `useEffect`, raw
   `setTimeout`/`setInterval` outside custom hooks (`next/src/hooks/` or `use*.ts(x)`), or
   suppression comments (`eslint-disable`, `@ts-ignore`, `@ts-expect-error`) are blocked;
   existing counts may only decrease.
4. **Contrast, dates & layout:** `scripts/check-contrast.mjs`, `pnpm validate:dates`, and
   `scripts/check-layout.mjs` guard visual and content invariants.

## Verification Commands

```bash
pnpm lint            # ESLint + React Hooks rules
pnpm guardrails      # Boundary & shrinking-ratchet check
pnpm format:check    # Prettier check
pnpm build           # Next static export + Markdown output + Pagefind
pnpm check           # Contrast check + Paraglide compile + tsc --noEmit
pnpm validate:dates  # Post frontmatter date validation
pnpm check:layout    # Headless Chrome layout smoke check (after build)
```
