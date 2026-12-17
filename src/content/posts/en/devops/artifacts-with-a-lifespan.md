---
title: 'Artifacts With a Lifespan: How an Agent Harness Decides Which Pages to Keep'
description: 'An agent can build a useful page in minutes. The expensive part is the page it built months ago that still looks current.'
date: 2026-12-18T00:00:00.000Z
updated: '2026-12-18'
expanded: true
tags:
  - b3
  - devops
  - architecture
category: devops
draft: false
lang: en
references:
  - url: 'https://claude.com/resources/articles/how-the-claude-code-team-uses-artifacts'
    title: How the Claude Code team uses Artifacts
    type: official
  - url: 'https://code.claude.com/docs/en/artifacts'
    title: Share session output as artifacts - Claude Code Docs
    type: official
  - url: 'https://code.claude.com/docs/en/routines'
    title: Routines - Claude Code Docs
    type: official
source_content_hash: 88e64dbfce99908420f7cbd824ace9a309b65a314c4a23270178f76b11dba3bb
---

That second kind of page kept turning up in B3, my personal agent harness and
knowledge repository. Over seven months it collected generated HTML on two
tracks: bilingual workflow pages rendered by `scripts/workflow-pages.js`, and an
interactive Cytoscape architecture viewer built from
`projects/b3/architecture/model.json`. Each page was useful on the day it was
made. None of them said how long it should live, who checked that it still
helped a reader, or what should happen when the workflow it described retired.

B3 now treats that as a lifecycle problem.

Below is what an audit on 2026-12-18 found, the classification I borrowed from
Anthropic, the checker I built around it, and the part I have not proven yet.

## A generated view can drift while its build stays quiet

The architecture viewer was the first problem. Its build script
(`projects/b3/architecture/frontend/build.js`) injected `model.json` into
`index.html`, had no `--check` mode, and left an untracked copy of `model.json`
beside the page. Nothing compared the page with its source, so the only record
of drift was the dated snapshots:

| Snapshot   | Nodes / edges | Series entries | Note                              |
| ---------- | ------------- | -------------- | --------------------------------- |
| 2026-05-30 | 92 / 134      | 10             | Baseline                          |
| 2026-06-14 | 92 / 134      | 10             | No change                         |
| 2026-08-18 | 95 / 138      | 10             | Small growth                      |
| 2026-12-03 | 67 / 102      | 10             | Manual rebuild                    |
| 2026-12-18 | 67 / 102      | 11             | Rebuilt with `--check`; this post |

A rebuild may shrink a model. The trouble came with it: the December 3 rebuild
renamed the ten series slugs, and the public `/system/b3` page listed every
existing article as planned until a follow-up fix restored them. Then a December
14 model edit left the public snapshot out of date while `snapshot:3b:check`
still exited 0. That validator checked schema and privacy on the committed
JSON. It never checked freshness against `model.json`.

## Green hash checks can hide prose that points at a retired tool

The workflow pages looked healthier. They already carried 19 source pins
(`6 + 10 + 3` `describes:` entries that pin skill versions and file SHA-256
hashes), and every pin matched. That check, `workflow-pages.js --check`, runs in
B3's local pre-commit and pre-push hooks. It does not run in a CI job, so it
only guards commits made on a machine with the hooks installed.

The same audit still found three kinds of reader rot:

- `projects/b3/architecture/README.md` still sent readers to the pane-runner
  workflow page (`herdr-task-session/`), whose runner had retired four days
  earlier. The page was still on disk, so the link resolved.
- `subsystems.md` described a standalone cleanup skill as retired, ten days
  after it had been rehired.
- Two wrap references named a snapshot task that does not exist
  (`snapshot:b3:check` instead of `snapshot:3b:check`).

No structural check in v1 would have caught the README problem, because
nothing structural was broken. The link pointed at a file that existed; the
prose was wrong about which runner was current. Only a person rereading the
guide on a set date, or a session that starts there and records where it ended
up, catches that kind of rot.

## The first sorting question is how long a page stays relevant

Anthropic's article on how the Claude Code team uses Artifacts sorts pages into
two buckets with one question: _"How long will this artifact remain relevant?"_ Ephemeral
artifacts support one moment, like a review brief or a rollout timeline, and end
once someone acts on them. Living artifacts get revisited, so the article gives
them an upkeep cost: a named owner, or a scheduled routine that refreshes them.
The article also names "midputs", the half-finished work between an input and a
formal output, such as a prototype.

The habit I found most useful sits at the end of the ephemeral path: _"Before
you let an ephemeral artifact go, check whether the prompt or the layout are
worth keeping."_

B3 runs eight agent runtimes, and the Claude Code docs describe a hosted
artifact as _"one self-contained page with no backend"_. Making a hosted page
the place where a fact is edited would cut out the other seven runtimes and add
a second editable copy outside Git, which B3's one-edit-point rule (ADR-139)
forbids. So the adaptation came down to one rule. B3 calls the Git files of
record L0 and anything derived from them L1, and an artifact is always L1.
Generated HTML is derived from Markdown, JSON, or TLA+ sources, checked
locally, and retired when its reader goes away.

## Five lifespan classes decide where a page lives and when it ends

ADR-141 turns that question into five classes:

| Class                          | Purpose                                     | Storage                                                    | Upkeep                                        | Ends when                               |
| ------------------------------ | ------------------------------------------- | ---------------------------------------------------------- | --------------------------------------------- | --------------------------------------- |
| Ephemeral (`E`)                | One moment: a review brief or a hypothesis  | Gitignored `tmp/artifacts/` or an inline preview           | None                                          | Someone acted on it; deleted at cleanup |
| Midput (`M`)                   | Interactive step between options and a plan | Disposable single-file HTML with a "Copy as prompt" export | Harvest the decision into `plan.md` or an ADR | Decision harvested; HTML deleted        |
| Living-Local (`LL`)            | Ongoing reference that tracks repo state    | Committed deterministic HTML or an on-demand dashboard     | `artifact:` card, checks, `review_by` date    | Its `end_condition` fires               |
| Living-Hosted (`LH`, reserved) | Hosted copy of a living-local page          | Hosted URL rendered from the local page                    | Provenance tags; local stays canonical        | Not defined until v2                    |
| Blueprint (`B`)                | Reusable prompt or layout                   | `resources/templates/artifacts/`                           | 30-day reuse expectation                      | Reuse expectation refuted               |

A blueprint is promoted only after use on at least two distinct session dates
and a human approval. Anything that needs a backend, viewer login, multiple
routes, persistent writes, or more than 23 MiB is not an artifact at all. It
gets its own repository.

Placement follows the repository. My personal repositories keep living pages
under `projects/<repo>/artifacts/` inside B3, outside any publishable package
root. Shared team repositories get no tracked changes: ephemeral HTML goes under
an ignored `.local/artifacts/`, and living views stay in the private B3 tree.

Enforcement has a limit. A library inside the repo is advisory for hosted
publishing: it can refuse a path when asked, but it cannot stop an agent that
calls a publish tool directly. On shared team repositories the real lockout
comes from launcher environment controls
(`CLAUDE_CODE_DISABLE_ARTIFACT=1`, `CLAUDE_CODE_ARTIFACT_PUBLISH_EDITS=0`) or an
untracked local setting (`"enableArtifact": false`).

## Each living page carries its own card instead of a central registry

The obvious design was a central `artifacts.json`. B3's own retirement ledger
argued against it: a static tier-decay model ran 770 report-only sweeps and
changed zero tiers, a hand-maintained rules index missed five rules, and a
central skill registry duplicated 56 records the filesystem already held. A
central inventory would repeat that pattern, and concurrent worktrees would
fight over it.

So each living page declares itself in the frontmatter of the `README.md` next
to it. This is the real card for the architecture viewer:

```yaml
artifact:
  id: b3-architecture-frontend
  owner: brandon
  reader:
    "B3 operator exploring layer boundaries, subsystem ownership, and flows
    before architecture edits"
  outputs:
    - index.html
  verify:
    generator: architecture-frontend
    review_by: "2027-03-18"
  end_condition:
    kind: standing
```

`verify.generator` names an entry in a closed allowlist inside
`scripts/artifact-check.js`, so the YAML never carries a shell command. Unknown
keys and unparseable cards fail, and a page marked `status: deprecated`, as the
pane-runner page now is, is refused a living card. Privacy is default-deny,
which mattered: 5 of the 19 existing pin paths had no row in the privacy
matrix.

The CLI runs offline. These are its outputs on 2026-12-18:

```text
$ bun scripts/artifact-check.js check
artifact-check: 3 living card(s) ok

$ bun scripts/artifact-check.js due --today 2026-12-18
artifact-due: 0 due across 3 living card(s) (2026-12-18)

$ bun scripts/artifact-check.js health --today 2026-12-18 --out tmp/artifacts/b3-health.html
artifact-health: wrote tmp/artifacts/b3-health.html (10029 bytes)
```

`check` runs the registered generators in `--check` mode (including the
viewer's new `build.js --check`) and validates every pin. `due` flags overdue
`review_by` dates and triggered end conditions. `health` writes a 10,029-byte
dashboard with no model call, no network request, owner-only permissions, and a
Content-Security-Policy that allows only its own hashed inline style and script.
In v1 the CLI is advisory: B3 runs it at wrap and triage, not as a commit
blocker.

## The loop that fixes the harness now harvests and prunes pages

In [A Harness That Fixes Itself](/posts/a-harness-that-fixes-itself) I described
B3's loop for agent friction: capture it, propose a fix, let a human approve it,
and prune what stops earning its cost. That loop now runs on GitHub issues
rather than the retired local friction log, but its shape has not changed.
ADR-141 extends the same loop to generated pages.

```mermaid
flowchart LR
  A["Ephemeral or Midput page"] --> B{"Worth keeping?"}
  B -- "No" --> X["Delete at cleanup"]
  B -- "Yes" --> H["Harvest line at wrap"]
  H --> G{"Seen on 2+ session dates?"}
  G -- "Not yet" --> W["Wait in harvest ledger"]
  G -- "Yes, human approves" --> L["Living-Local page or Blueprint"]
  L --> V["Pins, generator check, review_by, outcome_check"]
  V --> E{"30-day expectation"}
  E -- "Confirmed" --> K["Keep"]
  E -- "Refuted" --> R["Fix or retire in one commit"]
```

The diagram has four loops inside it:

1. Harvest comes first. Before a useful midput is deleted at wrap, the session
   appends one line to a private, append-only
   `.agents/artifacts/harvest.jsonl`. A pattern becomes a candidate only after
   use on at least two distinct session dates, and a human still approves its
   promotion.
2. Verification comes in two kinds. Pins and generator checks prove bytes and
   hashes. `outcome_check` events record whether a real session that started at
   a living guide reached the right live procedure with zero corrections. Only
   the second kind would have caught the README.
3. Pages feed the harness. The `decision-midput.md` blueprint and the health
   board both export a prompt, so a decision made on a page returns to a Git
   session as text.
4. The fourth is a kill switch: the 30-day trial in the next section.

## The design is on a 30-day trial with no verdict yet

On 2026-12-18 I installed two falsifiable expectations in B3's expectations
ledger. Both are due 2027-01-17:

- `141-architecture-guide-reader-outcome`: at least two distinct post-ship
  session dates on which a session starting at the architecture guide reached
  the right procedure with zero corrections.
- `141-artifacts-v1-cross-session-reuse`: at least two distinct post-ship
  session dates that reuse `decision-midput` or the health board without
  friction.

Both count only events from 2026-12-19 onward, so my own testing during the
build cannot grade itself. If either is refuted, B3's retirement procedure
(ADR-086) applies: fix the guide, or retire the v1 assets in one commit.

Neither has a verdict yet. Everything above is a design and a set of checks,
not a result. I will update this post when the two expectations resolve.

The overhead only pays for pages that outlive a session. A one-off debug chart
belongs in `tmp/` with no card. I would also hold off on scheduled cloud
routines or mandatory commit blockers until manual runs on two separate dates
show that someone returns to the page.

## What I would copy

1. Ask how long a page will stay relevant, and write the answer down.
2. Keep facts in Git and treat every rendered page as a derived view.
3. Put lifecycle metadata next to the page, not in a central registry.
4. Give every generator a `--check` mode, and know where that check runs.
5. Pair hash checks with dated rereads and reader-outcome records.
6. Harvest a prompt or layout before deleting a page, and promote it only after
   it recurs.
7. Put the system itself on a dated, falsifiable trial with a retirement path.

Generated pages are cheap to make, which makes them look disposable. They are
also expensive to trust, so a page needs a declared reader, an owner, and an end
condition before it gets a place in the repository.

The goal is a harness that keeps the pages that still help a reader and deletes
the ones that only look current.
