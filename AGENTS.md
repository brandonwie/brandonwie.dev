---
tags: [personal, reference]
created: 2026-10-09
updated: 2026-12-27
status: active
---

# AGENTS.md

Local agent instructions for this repository come from the B3 project profile,
linked on each machine as the git-ignored `AGENTS.override.md`. This committed
file holds the review pointer that hosted reviewers read, plus a project-context
pointer for fresh or cloud clones.

## Project Context (Fresh / Cloud Clones)

On fresh or cloud clones where the git-ignored `.agents/` rules and
`AGENTS.override.md` symlink are absent, read [`CLAUDE.md`](CLAUDE.md) (or, if
that symlink does not resolve, the sibling checkout at
`../b3/.agent-ssot/project-claude/brandonwie.dev.md`) for repository
architecture, blog voice, and build commands.

## Code Review Rules

Review every pull request against [`REVIEW.md`](REVIEW.md), the single review
standard for this repository. Read it before the diff and apply all of it:
what to report and skip, the finding format and its priority scale, the review
categories, and the verification gates. Where it disagrees with general best
practice, `REVIEW.md` wins.
