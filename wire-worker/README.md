# AI Wire history

The blog remains a static Next.js export. The Worker `brandonwie-ai-wire` owns
only `/api/wire/*` on the apex and www hosts. No request for an article,
an asset or the live spiral needs this service. It has no dependency on
modu.tools, a paid X API subscription, an LLM or a second database service.

The 48-hour live view still reads its original public sources in the browser.
The archive saves selected announcements, paper metadata, matches to discussion
IDs and dated model results. It does not retain social posts, comments, full
articles, abstracts, model files or visitor searches.

## Read contract

| URL                                                           | Result                                                                                                                        |
| ------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `/api/wire/archive`                                           | Newest available publication month, list of saved months, entries, most recent successful source check and any failed sources |
| `/api/wire/archive?month=2026-12`                             | One month of entries in descending UTC publication order                                                                      |
| `/api/wire/models?board=webdev`                               | Two newest complete editions and the available days for this board                                                            |
| `/api/wire/models?board=webdev&from=2026-12-08&to=2026-12-10` | Two specific comparable editions                                                                                              |
| `/api/wire/status`                                            | Entry and edition counts, SQLite file size in bytes, and per-source attempts, last successes and failure counts               |

All reads are GET. An invalid selection returns 400. A date with no record
returns 404. Before there is an edition, an unqualified read can return 503.
The API marks responses noindex. Successful history reads can be cached for
five minutes. Status and errors have no shared lifetime. Search text stays
in the tab. A URL can specify a selected month or ranking dates.

The static export includes a dated sample in each language. It covers 34 real
announcements and preprints, plus three top-15 editions in each of four
categories as of the initial release. A failed request leaves dated results
and a retry button. No JavaScript is needed to read the initial selection or
the worked example. Do not represent the fallback as current data.

## Collection and interpretation

The only writer is the scheduled handler. At minute 13 of each UTC hour it
invokes a single SQLite-backed Durable Object named `wire-history-v1`. Keep
the object name, the `WireArchive` class and its storage binding stable.
Readers never start a harvest. The first run imports the dated examples,
checks all 11 lab and engineering feeds, seven Daily Papers dates, arXiv,
four Arena boards and the discussion index.

Further runs rotate two lab feeds each hour, check the current and previous
UTC day plus one earlier Daily Papers date, query the latest arXiv submissions
every six hours, refresh one Arena category per hour, and match recent Hacker
News discussions. The current selection is bounded by feed windows. The
starting import does not reconstruct everything ever published.

- [Source definitions](./sources.ts) list the publisher feeds. The collector
  checks publication dates and publisher addresses. It restricts broader
  engineering feeds to relevant topics and samples up to 24 items per feed.
  The age limit on incoming lab entries is one year. Existing records do not
  expire when they fall out of the feed.
- A paper has one ID across arXiv versions and Hugging Face appearances.
  Publication and feature dates are distinct. The archive compares UTC
  calendar dates for the selected month. Its late-feature count cannot
  estimate how long an average preprint waits for recognition.
- A discussion is attached only when the article URL or arXiv ID matches.
  The query asks Algolia for URLs and IDs. An absent badge can mean the
  discussion was outside the sample.
- [Arena](https://huggingface.co/datasets/lmarena-ai/leaderboard-dataset)
  publishes these tables under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
  The reader selects the overall top 15 per board, calculates changes and
  displays score intervals. Text, vision and search use style control. Web
  development uses raw scores. A date is the dataset's release date.
  Dropping out of the displayed list does not prove retirement or regression.
- One source is committed at a time. A malformed result or timeout preserves
  its previous data. A scheduled event replay skips attempted tasks. A
  correction updates the record and adjusts month counts. One day's revised
  ranking replaces that day's row. It never overwrites a different date.

## Local verification

The root pnpm scripts use the pinned Wrangler. No production credentials are
required for local storage. The scheduled handler contacts public feeds.

```sh
pnpm wire:test
pnpm wire:check
pnpm build
pnpm wire:dev
```

In a second terminal, trigger the local scheduled handler and start the
same-origin preview.

```sh
curl --fail 'http://127.0.0.1:8791/cdn-cgi/handler/scheduled?cron=13+*+*+*+*'
curl --fail 'http://127.0.0.1:8791/api/wire/status'
WIRE_PREVIEW=1 pnpm preview
```

Visit both locales of `/wire/archive` and `/wire/models`. Choose an old
month, look up a paper by ID, compare two release dates and reload. Restart
the Worker with the same local storage location and verify the totals.
Run plain `pnpm preview` to exercise the static fallback. The preview proxy
is opt-in, local only, and limited to the three read routes.

## Refreshing the checked-in example

The build has no upstream fetch step. A maintainer explicitly chooses the
public [dataset revision](https://huggingface.co/datasets/lmarena-ai/leaderboard-dataset/commits/main),
reads the release files and reviews the result before committing it.
The first example used the revision below.

```sh
mkdir -p tmp
uv run --no-project --with duckdb scripts/wire-boards.py f6bfae69b6574261bc12ef1d80622d4cdfbde3bd tmp/wire-boards.json
pnpm exec tsx scripts/wire-snapshot.ts tmp/wire-boards.json
pnpm wire:test
```

The historical dataset viewer sometimes timed out. The offline refresh uses
the published Parquet files at a specific revision. The hourly collector only
needs the much smaller latest results. Keep both December 8 and 10 web
development editions until the worked example and its test change together.

## Release and recovery

The Pages build publishes the static site from the main branch. The Worker
is a separate deployment using [its Wrangler configuration](./wrangler.jsonc).
The two routes must remain restricted to the API path. Run a dry run before
a Worker release. Confirm the account, the absence of conflicting routes,
the Worker version, the schedule and the status response. Verify the first
successful scheduled import before relying on the database. Cloudflare
[allows up to 15 minutes](https://developers.cloudflare.com/workers/configuration/cron-triggers/)
for schedule changes to propagate.

Monitor `databaseBytes`, the last successful harvest, per-source failures
and the [Cloudflare Durable Objects dashboard](https://developers.cloudflare.com/durable-objects/platform/pricing/).
Database size is for this object. Daily quotas include other applications
in the same account. A browser pageview is neither one SQL row read nor one
guaranteed ad impression. Check actual usage before considering a paid plan.

If a release fails, restore the prior Pages deployment and the last compatible
Worker version. On first install there is no earlier Worker. Detach just the
new routes and disable its trigger to pause it. The static reference pages
remain usable without the API. Keep the namespace intact. Cloudflare's
[Durable Object class deletion](https://developers.cloudflare.com/durable-objects/reference/durable-objects-migrations/)
permanently removes its history.
