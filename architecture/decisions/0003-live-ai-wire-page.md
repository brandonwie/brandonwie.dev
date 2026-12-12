---
tags: [architecture, adr, decision, ai-wire, live-data, design-system]
created: 2026-12-03
updated: 2026-12-12
status: completed
related:
  - ./0002-v2-text-first-blog.md
  - ./0004-ai-wire-history.md
  - ../../DESIGN.md
  - ../../README.md
when_used: Read before a change to the AI wire page (`/wire`), its sources or its motion.
---

# ADR-0003 · A live AI news page that reads its sources in the browser

**Status:** Accepted, 2026-12-03 **Decision owner:** Brandon **Issue:**
brandonwie.dev #94, "feat(wire): add a live AI news page with a 48-hour spiral"
**Extends:** [ADR-0002](./0002-v2-text-first-blog.md) (adds one motion
exception)

[ADR-0004](./0004-ai-wire-history.md) extends the Wire with persistent history.
The original live view retains the client-only architecture below.

## Context

- **Who and when:** Brandon set the goal on 2026-12-03: an aesthetic, live feed
  of the latest AI news on the blog. Use X or a free source. Do not add a
  backend server. The site already has many posts, so the bundle must not grow.
  Be creative and ambitious.
- **Where:** a new route, `/wire` and `/ko/wire` (`next/src/wire/`,
  `next/src/components/wire/`, `next/app/styles/pages/wire.css`).
- **What existed:** a static export on Cloudflare Pages with no server runtime.
  `/feed` already holds the list of social campaigns, so the new page needed
  another address. ADR-0002 limits motion to colour and opacity, with the talk
  deck as the one exception.

## Decision drivers

- No server, no key and no cost: the reader's browser must be able to call each
  source directly, without a credential.
- Other pages must not pay for this page: no new dependency, and its code and
  styles load on its route only.
- The page must be worth looking at. It must also stay a usable list of links
  for a keyboard, a screen reader and a reduced-motion setting.
- A source can fail or change. The page must say so and keep the other sources.

## Options considered

### Sources

Each option was probed from a browser origin on 2026-12-03.

| Option                                                               | Pros                                                                  | Cons                                                                                                                                                        | Chosen |
| -------------------------------------------------------------------- | --------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- | :----: |
| A. X API v2                                                          | The accounts Brandon follows                                          | No CORS and no keyless read, so it needs a server function that holds a secret. Pay per use: an estimated USD 10 to 40 a month for this page. Display rules |   ✗    |
| B. X embedded timeline                                               | No key                                                                | A third-party script on the page, a fixed look, and no update after it renders                                                                              |   ✗    |
| C. RSS of the labs, the arXiv API                                    | Primary sources                                                       | No CORS headers, so each needs a proxy, and a proxy is a backend                                                                                            |   ✗    |
| D. Keyless public APIs with CORS: Hacker News, Hugging Face, Bluesky | Free, no key, callable from a browser. Bluesky has a WebSocket stream | Each host sees the reader's IP address. An API can change without notice                                                                                    |   ✅   |

### Form

| Option                                                         | Pros                                                                                           | Cons                                          | Chosen |
| -------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- | --------------------------------------------- | :----: |
| A. A list of headlines in the row style of the post index      | Inside every rule of ADR-0002                                                                  | It shows no time, no source mix and no change |   ✗    |
| B. A spiral of the last 48 hours beside the list ("Half-life") | One picture shows when the news came, from where and how hot. The list stays the readable form | It needs motion other than colour and opacity |   ✅   |

## Decision

Sources D, form B.

1. **Four lanes, three hosts.** Hacker News through the Algolia search API
   (stories whose title holds an AI term). Hugging Face daily papers and
   trending models. Posts by a fixed list of Bluesky accounts
   (`next/src/wire/accounts.ts`) from the public AppView, with the Jetstream
   WebSocket for new posts. A Bluesky post must hold an AI term.
2. **The browser does all of it.** No request passes through this site. Each
   response is parsed at the boundary into one item shape
   (`next/src/wire/parse.ts`): only `http` and `https` links pass, and every
   string is rendered as text. Requests send no cookie and no referrer.
3. **The spiral.** The angle of a story is its local time of day, so the two
   ends of the 48 hours meet on one line: now. The radius is the age. The lane
   is the source. The size is the heat among the stories of the same source,
   because points, upvotes and likes do not compare. The opacity halves every
   12 hours, down to a floor of 20%.
4. **One motion exception.** The page moves the marks of the spiral: a replay
   of the 48 hours (once on load, then on demand), a ring around a new story,
   and a line through the stories of one subject. This motion is declared only
   under `prefers-reduced-motion: no-preference`, never moves the page layout,
   and the live updates have a pause control. A paused page does not change
   and sends nothing: a pause cancels the requests on their way and ends the
   replay on load. A replay or a ring that plays when the reader turns the
   reduced-motion setting on ends at once. `DESIGN.md` records the exception.
5. **The list is the content.** The spiral is one image for assistive
   technology, with a description. Every story is a link in the list. A story
   that arrives later waits behind a "new" button, so rows never move under the
   reader. A pause on a page that shows stories ends the first fill, so a
   story that comes after the resume waits too.
6. **Route-only code.** The route file imports the stylesheet, and only the
   route imports the components. The page adds no dependency.
7. **Polite polling.** Hacker News every 4 minutes, the others every 30
   minutes, Bluesky every 5 minutes while the stream is down. Every 5 minutes
   the page also reads the Bluesky accounts and every shown post again.
   Polling stops while the tab is hidden or paused, and an error doubles the
   wait. A resume asks again after half a second, so a key that is held down
   sends nothing. A 30-minute session cache fills the page on a return visit.
8. **The marks of each source count.** No person reads a story before it
   shows, so the page obeys the marks that a source sets. Bluesky: the page
   skips an account or a post that carries the `!no-unauthenticated` label,
   skips a labelled post, and removes a post when its delete event arrives.
   The 5-minute read covers a shown post of any age: a post that took a
   label or was deleted leaves the page then. An account that takes the
   label during a visit leaves the page with all its posts at that read, and
   the stream then brings no new post of it. Hugging Face: the page skips a
   model tagged `not-for-all-audiences`, and drops a shown model when a
   later answer carries the tag. Hacker News: a story needs 10 points among
   the most voted and 3 among the newest.

## Consequences

- **Good:** other pages gain less than 1 KB. Measured on the build of
  2026-12-03: each existing page gained 231 bytes of script, 130 bytes of HTML
  (the navigation link) and 405 bytes of shared stylesheet (two rules that
  keep five navigation links inside a 280 px screen). `/wire` adds one script
  of 32.7 KB (12.4 KB gzip) and one stylesheet of 9.0 KB (2.5 KB gzip).
- **Good:** a failed source gets one line with the reason and the next try.
  Beside the spiral the line shows at once. On a one-column page it waits
  behind a "notices" button that floats over the page and takes no room, so a
  note never moves a row; with no story on the page the lines show in full.
  After 20 unreadable stream frames the page falls back to polling.
- **Cost:** the page needs JavaScript, and says so without it. The built HTML
  holds no news: a search engine sees the explanation and the empty controls.
- **Cost:** the reader's browser contacts `hn.algolia.com`, `huggingface.co`,
  `public.api.bsky.app` and a `jetstream` host of `bsky.network`. The first
  paragraph of the page says so.
- **Cost:** curation is code. The account list and the subject terms
  (`next/src/wire/topics.ts`) change through a commit.
- **Cost:** the account list, the AI terms and the marks of item 8 are the
  only filters. A Hacker News title or a model name can be one that Brandon
  would not choose.
- **Not done:** X. The smallest design that works is a Cloudflare Pages
  Function that holds a secret. That is a backend with a monthly cost, so it
  needs a new decision.
