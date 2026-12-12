---
tags: [architecture, adr, decision, ai-wire, data]
created: 2026-12-12
updated: 2026-12-12
status: accepted
related:
  - ./0003-live-ai-wire-page.md
  - ../../wire-worker/README.md
---

# ADR-0004 · Keep public AI history alongside the live Wire

## Context

The [live Wire](./0003-live-ai-wire-page.md) shows 48 hours. A recent paper
or release disappears when it leaves that window. A ranking is also hard to
interpret without a previous edition. On December 12 Brandon chose a persistent
archive on the blog with public sources and no paid social API.

## Decision

Keep the original client-side spiral. Add two statically exported, bilingual
pages for research and lab news history and for comparing saved Arena editions.
Both include actual dated examples and direct sources. The blog build needs
no remote data. Only these new views read the history service.

A separate Cloudflare Worker serves three read routes under `/api/wire/`.
An hourly handler collects selected metadata in one SQLite-backed Durable
Object. A publication keeps one stable identity. An Arena release keeps
one row per category and publication date. A failed feed cannot replace
another publisher's saved results. The same service supports both locales.

The service stores no social-post bodies, article text, reader queries or
accounts. Each saved headline links to its publisher. The browser calculates
the feature-date gap for papers and compares model rank and score changes.
These measurements are conditional on the observed sample.

## Consequences

The blog and Worker deploy separately. If service is interrupted the blog
remains accessible with a dated selection and an explicit notice. Historical
coverage starts with the reference examples and the public feeds available
when collection begins. Review quota usage, source failures and the public
correction channel. Preserve the storage namespace during rollback. The
[operations guide](../../wire-worker/README.md) records the data sources,
storage contract, local verification and recovery steps.
