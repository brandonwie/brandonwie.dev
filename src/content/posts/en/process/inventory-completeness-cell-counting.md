---
title: '"Complete Inventory" Claims Need Executable Cell-Counting'
description: >-
  Summary phrasing hides missing entries in multi-dimensional inventories such
  as i18n keys across locales. State coverage as a cell count, expand every
  column, and verify it with a script.
date: 2026-05-05T00:00:00.000Z
updated: '2026-12-14'
tags:
  - process
  - documentation
  - i18n
  - verification
category: process
draft: false
lang: en
expanded: true
references:
  - url: 'https://googlesamples.github.io/android-custom-lint-rules/checks/MissingTranslation.md.html'
    title: 'Android Lint — MissingTranslation (Incomplete translation)'
    type: official
  - url: 'https://www.nasa.gov/reference/appendix-d-requirements-verification-matrix/'
    title: 'NASA Systems Engineering Handbook — Appendix D: Requirements Verification Matrix'
    type: official
source_content_hash: 6dcebaa5c79e7519d29b95ecb6862d56e0a9856102962eb82e8dad6cf765f88f
---

An internationalization (i18n) inventory came up in a documentation review claiming complete coverage across 23 keys in three locales. On a quick skim it looked finished, because every key was listed in order. Then a reviewer checked the backing comma-separated values (CSV) file cell by cell and found dozens of missing translations.

The same failure shows up in any multi-dimensional inventory, like keys by locales or roles by permissions. A summary such as "all 23 keys populated" can be true on one axis while hiding wide gaps on the other. Someone skimming the doc cannot tell the difference unless you report coverage at the cell level and check it.

## How summary phrasing hides gaps

Take an invented 23-key onboarding namespace (`onboarding.*`) tracked across three locales (`en`, `ko`, `ja`). The header says:

> **23 keys** under `onboarding.*`, all populated for `en` / `ko` / `ja`.

Broken down by cell, the four groups in that inventory look like this:

| Group | Keys | Populated locales | Expected cells | Populated cells | Missing cells |
| --- | --- | --- | --- | --- | --- |
| `onboarding.intro.*` | 8 | `en`, `ko`, `ja` | 24 | 24 | 0 |
| `onboarding.hint.*` | 12 | `en` only | 36 | 12 | 24 |
| `onboarding.shared.*` | 2 | `en`, `ko`, `ja` | 6 | 6 | 0 |
| `onboarding.fallback.*` | 1 | `en` only | 3 | 1 | 2 |
| **Total** | **23** | — | **69** | **43** | **26** |

All 23 key rows are there. At the cell level, though, 26 of 69 are blank, more than a third of the matrix.

A condensed layout hides those gaps well. Here is the same entry written as a single-column summary line versus an explicit grid:

```markdown
<!-- Condensed: skims like a finished row -->
- `onboarding.hint.shortcut` — "Press Enter to continue"
```

```markdown
<!-- Explicit N × M grid: gaps stand out immediately -->
| Key | en | ko | ja |
| --- | --- | --- | --- |
| `onboarding.intro.title` | Welcome | 환영해요 | ようこそ |
| `onboarding.hint.shortcut` | Press Enter to continue | MISSING (PM owns) | MISSING (PM owns) |
```

Once each locale has its own column, a missing translation stops blending into the text around it.

## Five habits for checkable coverage

For any `N × M` (or higher-dimensional) inventory, five habits turn a vague completeness claim into something a reviewer or a script can check:

1. State the claim as a cell count. Write "23 keys × 3 locales = 69 cells; all 69 populated" instead of "complete inventory of 23 keys." A reviewer can verify a number, whereas a word like "complete" usually gets skimmed past.
2. Put every item in a row and every dimension in a column. Skip condensed lists, `"see CSV"` pointers, and merged cells that collapse one axis into prose.
3. Avoid placeholders that look filled at a glance. Strings like `TBD`, `N/A`, `see above`, `-`, or an em dash pass for real entries when you skim a table. If a value is still unknown, mark it loudly so a human and a script both treat it as open, such as `MISSING (PM owns)`. (That marker format is my own convention, not something from the references below.)
4. Re-run the count after the final edit. Even a quick `grep -c '|'` or line count catches rows that were added or dropped while addressing review comments.
5. Move the count into continuous integration (CI) once a matrix spans multiple PRs. Any table that grows over weeks drifts as soon as someone edits a row and forgets the header, unless a check fails when the declared count stops matching the filled cells.

## An executable cell-counting check

Manual counting works once, then breaks as soon as a later PR edits the table. A short script turns the cell count into a repeatable CI check.

This Python 3 script checks a CSV locale matrix against a declared key count and locale list. It fails if a locale column is missing, a key appears twice, or any cell is empty, holds a placeholder, or still carries a `MISSING` marker:

```python
# save as check_inventory.py
import csv
import sys

PLACEHOLDERS = {"", "-", "—", "tbd", "todo", "n/a", "see above", "see csv"}


def check_matrix(path: str, expected_keys: int, locales: list[str]) -> int:
    with open(path, newline="", encoding="utf-8") as fh:
        reader = csv.DictReader(fh)
        fieldnames = reader.fieldnames or []
        missing_cols = [loc for loc in locales if loc not in fieldnames]
        if missing_cols:
            print(f"FAIL missing locale column(s): {', '.join(missing_cols)}")
            return 1
        rows = list(reader)

    expected_cells = expected_keys * len(locales)
    seen_keys: set[str] = set()
    duplicates: list[str] = []
    hidden_gaps: list[tuple[str, str, str]] = []
    explicit_gaps: list[tuple[str, str, str]] = []

    for row in rows:
        key = (row.get("key") or "").strip()
        if key in seen_keys:
            duplicates.append(key)
        seen_keys.add(key)

        for loc in locales:
            val = (row.get(loc) or "").strip()
            if val.lower().startswith("missing"):
                explicit_gaps.append((key, loc, val))
            elif val.lower() in PLACEHOLDERS:
                hidden_gaps.append((key, loc, val or "<empty>"))

    populated = len(rows) * len(locales) - len(hidden_gaps) - len(explicit_gaps)
    print(f"Keys     : {len(rows)} (declared {expected_keys})")
    print(f"Cells    : {populated}/{expected_cells} populated")
    print(f"Hidden   : {len(hidden_gaps)} empty/placeholder cell(s)")
    print(f"Explicit : {len(explicit_gaps)} marked MISSING")

    if duplicates:
        print(f"  FAIL duplicate key(s): {', '.join(duplicates)}")
    for key, loc, val in hidden_gaps[:5]:
        print(f"  FAIL hidden gap  : {key} [{loc}] = {val!r}")
    for key, loc, val in explicit_gaps[:5]:
        print(f"  FAIL explicit gap: {key} [{loc}] = {val!r}")

    failed = (
        len(rows) != expected_keys
        or bool(duplicates)
        or bool(hidden_gaps)
        or bool(explicit_gaps)
    )
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(check_matrix(sys.argv[1], int(sys.argv[2]), sys.argv[3].split(",")))
```

Running it on a three-key sample that mixes an em dash, `TBD`, and explicit `MISSING` markers exits with code 1:

```bash
python3 check_inventory.py sample_inventory.csv 3 en,ko,ja
```

```text
Keys     : 3 (declared 3)
Cells    : 5/9 populated
Hidden   : 2 empty/placeholder cell(s)
Explicit : 2 marked MISSING
  FAIL hidden gap  : onboarding.hint.shortcut [ko] = '—'
  FAIL hidden gap  : onboarding.hint.shortcut [ja] = 'TBD'
  FAIL explicit gap: onboarding.fallback.offline [ko] = 'MISSING (PM owns)'
  FAIL explicit gap: onboarding.fallback.offline [ja] = 'MISSING (PM owns)'
```

The script cannot tell whether a translation reads well. What it catches is the simpler failure where 26 blank cells sit behind a "complete" heading and nobody notices during review.

## How build tools and verification standards apply the same principle

Other domains run into the same problem and solve it the same way: list every item instead of trusting a summary.

On the localization side, [Android Lint's `MissingTranslation` check](https://googlesamples.github.io/android-custom-lint-rules/checks/MissingTranslation.md.html) states the rule plainly: "If an application has more than one locale, then all the strings declared in one language should also be translated in all other languages." It treats missing entries as an error by default. If a string is meant to stay untranslated, you have to opt out explicitly with `translatable="false"` or by placing it in `donottranslate.xml`. Leaving a translation blank does not count as intentional.

Systems engineering uses the same structure in the [NASA Systems Engineering Handbook (Appendix D: Requirements Verification Matrix)](https://www.nasa.gov/reference/appendix-d-requirements-verification-matrix/), which tracks requirement coverage row by row instead of in a narrative summary: "The matrix should identify each “shall” by unique identifier and be definitive as to the source, i.e., document from which the requirement is taken." That handbook governs formal aerospace verification, not Markdown i18n tables, so I use it here as an analogy only. The idea is the same either way: put every item on its own line so a missing entry stays visible instead of getting buried in a summary.

## Why small inventories slip past review

Part of the problem is that summary phrasing is cheap to write and expensive to check. Writing "all 23 keys populated" takes two seconds and leaves the counting to whoever reviews the document. Writing `23 × 3 = 69 cells` feels a bit pedantic up front, so authors skip it, even though it saves the reviewer the math.

Condensed rows make that worse: a key followed only by its English string looks complete to a skimming eye, while separate `en | ko | ja` columns show blank slots before anyone runs a script. Size adds another blind spot. Large matrices usually get tooling early because nobody can maintain them by hand, whereas small inventories of ten to thirty rows sit in the awkward middle where authors write prose summaries and reviewers assume someone already checked the count.

I ran into the same pattern with [declared source priority during doc reconciliation](/posts/doc-reconciliation-source-priority-discipline). A rule stated at the top of a document stops holding as soon as nobody applies it entry by entry.

## When to use cell counting (and when to skip it)

Explicit cell counts and a checker script are worth the effort when a document is supposed to be a complete reference across two or more fixed dimensions:

- i18n key inventories (`keys × locales`)
- Rule-test matrices (`rules × test cases`)
- Component-state matrices (`components × states`)
- Permission tables (`roles × resources`)
- Compatibility matrices (`features × platforms`)

They are unnecessary overhead when the format does not fit:

- Pure prose documents with no enumerable grid.
- Early drafts or scratch notes explicitly marked as work in progress.
- Documents meant to show a representative sample instead of exhaustive coverage (call it a "representative sample", not "complete").

The trade-off is table width and one more small script to maintain. Expanding every locale or platform into its own column makes Markdown tables wider to read and noisier to diff. For a living coverage reference that friction pays for itself; for a throwaway note it does not.

## Practical takeaway

When an inventory covers more than one dimension, a row count does not prove it is complete. State the cell count (`N × M = K cells`) and give each dimension its own column so blank slots stay visible. Label missing values explicitly rather than hiding them behind placeholder dashes, and for any table that keeps changing across PRs, back the count with a small CI script instead of relying on manual review.

## References

- [Android Lint: MissingTranslation (Incomplete translation)](https://googlesamples.github.io/android-custom-lint-rules/checks/MissingTranslation.md.html): official Android Open Source Project lint check that enforces key-by-locale completeness and requires explicit opt-outs for non-translatable strings.
- [NASA Systems Engineering Handbook, Appendix D: Requirements Verification Matrix](https://www.nasa.gov/reference/appendix-d-requirements-verification-matrix/): official guidance on listing each requirement by unique identifier and source in a verification matrix, used here as a cross-domain analogy for item-level coverage.
