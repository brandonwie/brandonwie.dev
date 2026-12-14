---
title: 'Decide a Repo Split on the Cross-Cutting PR Rate, Not on Felt Coupling'
description: >-
  Before splitting a monorepo because it feels entangled, check Git history for
  cross-cutting PR rates, how that rate shifts over time, and author overlap.
date: 2026-09-21T00:00:00.000Z
updated: '2026-12-14'
tags:
  - general
  - devops
  - architecture
  - transferable
category: general
draft: false
lang: en
expanded: true
references:
  - url: 'https://codescene.io/docs/guides/technical/change-coupling.html'
    title: 'Change Coupling: Visualize Logical Dependencies (CodeScene Documentation)'
    type: authoritative
  - url: 'https://martinfowler.com/bliki/ConwaysLaw.html'
    title: "Conway's Law (Martin Fowler)"
    type: authoritative
  - url: 'https://git-scm.com/docs/git-log'
    title: 'Git Documentation — git-log'
    type: official
source_content_hash: 336ac532e161f05933b7f2cbd3394a9e128283619cd1006e95291155f71dd0e6
---

Someone proposes pulling a frontend out of a monorepo because it feels tangled up with the rest of the codebase. That frustration is usually real, even when it points to the wrong cause. When I checked the Git history on one proposal like that, the cross-cutting pull request (PR) rate came out to 33%. Worse, the dependency causing the pain sat in a different directory than the one slated for extraction.

Splitting a repo on gut feel alone often gives you two repositories and the same headache. What helped me was breaking the decision into two questions and checking the commit history before arguing about repository layouts.

## Two questions that get collapsed into one

Split proposals tend to mix technical feasibility with ongoing change cost. Separating the two settles a lot of the debate before anyone writes a migration plan.

| Question | What it inspects | Typical turnaround | What a "yes" proves |
| --- | --- | --- | --- |
| **1. Is this boundary severable?** | Builds, tests, types, deploys, and imports | An afternoon | No hard technical blocker prevents extraction |
| **2. Should it be severed?** | How often one unit of work touches both sides | A history pass | A repo wall will not tax everyday delivery |

The first question looks at static code relationships. The second looks at how the team changes the codebase over time, and in my experience it is the one that settles the call.

You can have a clean technical seam and still land on "do not split." Knowing you *can* move a directory into its own repo tells you nothing about whether every third feature will turn into two synchronized PRs afterward.

## Measuring change coupling from Git history

Rather than debating from intuition, I bucket every change in the repository's history by which side of the proposed boundary it touched: Side A only, the rest of the repo only, or both.

I start with `git log` and two flags from the [Git `git-log` documentation](https://git-scm.com/docs/git-log): `--no-merges` ("Do not print commits with more than one parent") and `--name-only` ("Show only the name of each changed file in the post-image tree"). Dropping merge commits matters because they do not carry an independent single-parent file list here, so leaving them in silently double-counts changes. I always call out that exclusion when sharing the numbers.

This small Python 3 script (tested on Python 3.10+) reads that `git log` stream and prints the three numbers I look at:

```python
# save as measure_coupling.py
import sys
from collections import defaultdict

SIDE_A = sys.argv[1]  # e.g. "frontend/"
if not SIDE_A.endswith("/"):
    SIDE_A += "/"

records = []
current = None

for raw in sys.stdin:
    line = raw.strip()
    if not line:
        continue
    if line.startswith("@@@"):
        if current is not None:
            records.append(current)
        sha, author, _subject = line[3:].split("|", 2)
        current = {"sha": sha, "author": author, "a": False, "b": False}
    elif current is not None:
        if line.startswith(SIDE_A):
            current["a"] = True
        else:
            current["b"] = True

if current is not None:
    records.append(current)

records.reverse()  # oldest to newest
records = [r for r in records if r["a"] or r["b"]]


def pct(n: int, d: int) -> str:
    return f"{(n / d * 100):.1f}%" if d else "0.0%"


total = len(records)
cross = sum(1 for r in records if r["a"] and r["b"])
only_a = sum(1 for r in records if r["a"] and not r["b"])
only_b = sum(1 for r in records if r["b"] and not r["a"])

print(f"Boundary prefix : {SIDE_A}")
print(f"Total changes   : {total}")
print(f"Side A only     : {only_a} ({pct(only_a, total)})")
print(f"Other side only : {only_b} ({pct(only_b, total)})")
print(f"Cross-cutting   : {cross} ({pct(cross, total)})")

if total >= 3:
    step = total // 3
    slices = [
        ("Early third ", records[:step]),
        ("Middle third", records[step : 2 * step]),
        ("Recent third", records[2 * step :]),
    ]
    print("\nTrend across history thirds:")
    for label, chunk in slices:
        c = sum(1 for r in chunk if r["a"] and r["b"])
        print(f"  {label}: {c}/{len(chunk)} ({pct(c, len(chunk))})")

author_sides: dict[str, set[str]] = defaultdict(set)
for r in records:
    if r["a"]:
        author_sides[r["author"]].add("a")
    if r["b"]:
        author_sides[r["author"]].add("b")

both_authors = sum(1 for s in author_sides.values() if s == {"a", "b"})
a_authors = sum(1 for s in author_sides.values() if s == {"a"})
b_authors = sum(1 for s in author_sides.values() if s == {"b"})
print(
    f"\nAuthor overlap  : {both_authors}/{len(author_sides)} touch both sides "
    f"(Side A only: {a_authors}, Other only: {b_authors})"
)
```

Run it against any candidate directory prefix:

```bash
git log --no-merges --name-only --pretty=format:'@@@%H|%ae|%s' \
  | python3 measure_coupling.py frontend/
```

One caveat: counting raw commits can skew the split cost in repositories that use merge commits with lots of small commits per branch. Counting PRs is closer to the real coordination cost because reviews and merges are where teams have to line up. If your repository squash-merges PRs onto `main`, each non-merge commit on `main` already maps one-to-one to a PR; otherwise, group commits by PR (or pull merged PR file lists from your hosting API) before making the final call.

## How to read the three numbers

The script prints three numbers, and looking at only one of them can hide what a split will cost.

### 1. Cross-cutting PR rate

This is the share of PRs that touch both sides of the proposed boundary. Every cross-cutting PR turns into a coordinated two-repo change after a split: two branches, two reviews, two CI runs, and a merge order to keep straight. My rough rule of thumb is that under ~10% cross-cutting PRs makes a split close to free, while around a third becomes a steady tax on delivery. Those cutoffs are just my rough thresholds based on what I have seen, and your team might draw the line higher or lower. Even so, putting a concrete number on the table gives everyone the same facts to look at.

### 2. Trend across history thirds

Breaking history into early, middle, and recent thirds shows whether the rate is dropping or staying flat as the codebase grows. A falling rate means the boundary is already forming on its own, so waiting makes an eventual split cheaper. When the rate stays flat across all three windows, time alone is unlikely to separate the two sides. [CodeScene's Change Coupling guide](https://codescene.io/docs/guides/technical/change-coupling.html) describes the same idea in version-control history: "Change Coupling means that two (or more) modules change together over time." Checking whether that rate drops or holds steady tells you if recent refactoring is loosening the boundary.

### 3. Author overlap

The last number is how many contributors edit only Side A, only the other side, or both. When the same engineers routinely work on both halves, putting a repository boundary between them adds coordination overhead while the same people still have to touch both repos. Separate repositories tend to pay off when they line up with separate teams. Martin Fowler's essay on [Conway's Law](https://martinfowler.com/bliki/ConwaysLaw.html) quotes Melvin Conway's original formulation: "Any organization that designs a system (defined broadly) will produce a design whose structure is a copy of the organization's communication structure." Drawing a repo boundary straight through one group's daily workflow pushes right against that communication pattern.

## Four ways a split can backfire

Having the numbers helps, though four mistakes still come up often when teams argue over a split.

### Cutting in the wrong directory

Before picking a boundary, find out where the painful dependency lives. If a split leaves the files causing friction coupled together on the wrong side, the team takes on two-repo overhead while keeping the original headache. In my view, that is one of the easiest ways to regret a split.

### Misreading dependency direction

A complaint framed as "we are entangled with subsystem X" often turns out to be "subsystem X depends on us." Which way the dependency points changes the fix. Moving your directory into a separate repo will not stop X from breaking when you change something; a published, versioned interface is usually what stops that.

### Splitting over an unguarded contract

Hand-mirrored types or payloads across a boundary already drift inside a single repository. After a split, that drift gets harder to catch and fix because one PR can no longer update both definitions together. Adding a generated contract (such as an OpenAPI schema or shared generated types) with a CI check first lets you re-measure afterward. Often that gate alone brings the cross-cutting rate down.

### Reading organizational precedent at the wrong scope

In the case I examined, the wider organization split frontends from backends across most repositories, while the nearest sibling project (newer and built by the same people) deliberately kept the monorepo layout and added per-unit build artifacts and scoped continuous integration (CI) instead. That closer precedent told me much more than the organization-wide pattern did. Looking at what the same group built most recently for a similar system is usually a better guide.

## Start with the reversible steps

A repository split is expensive to walk back once Git history, CI pipelines, release tooling, and permissions diverge. Almost every other improvement teams want from a split can happen inside the monorepo first, and none of that work goes to waste if you still split later.

```mermaid
flowchart LR
    A["Scoped CI & per-unit builds"] --> B["Ownership files (CODEOWNERS)"]
    B --> C["Generated contract gate"]
    C --> D["Re-measure cross-cutting PR rate"]
    D -->|"Low & aligned with teams"| E["Split repository"]
    D -->|"Still high or shared authors"| F["Keep monorepo, refine seams"]
```

Each of those earlier steps helps right away inside the monorepo: per-unit build artifacts cut wait times, ownership files clarify who reviews what, and a generated contract gate catches interface drift before merge. They are also easy to adjust as you learn, and you keep all of them if the team extracts the directory later. Since splitting the repository is the hard part to undo, putting it last keeps your options open.

## When this check helps, and when to skip it

This measurement is most useful when a "should this be its own repo, package, or service?" debate starts from everyday workflow friction instead of a hard requirement.

There are times when measuring history is beside the point because another constraint already settles the decision. Hard operational boundaries are the clearest case: separate access controls, distinct compliance rules, or an external consumer that needs an independently versioned artifact. Greenfield projects are another, because there is no shared commit history to inspect yet and you have to reason from expected team structure instead.

Genuinely independent products are a slightly different edge case. If two sides ship on separate schedules to different users yet still show a high cross-cutting PR rate, that usually points to a tangled domain model that moving repositories will not fix.

## Takeaway

Feeling entangled in a monorepo is a fair reason to look closer, though by itself it rarely tells you whether a split will help. Verifying that a boundary *can* be separated only covers the technical half. The commit history (cross-cutting PR rate, how that rate shifts over time, and author overlap) shows what a second repository will cost day to day. If those numbers stay high, reversible in-repo changes like scoped CI and contract gates are usually a better place to start than taking on permanent two-repo coordination.

## References

- [Change Coupling: Visualize Logical Dependencies (CodeScene Documentation)](https://codescene.io/docs/guides/technical/change-coupling.html): defines change coupling from co-evolving commits, temporal trends, and cross-team dependency overlays.
- [Conway's Law (Martin Fowler)](https://martinfowler.com/bliki/ConwaysLaw.html): explains how system structure mirrors organizational communication boundaries and why architecture and team decomposition need to fit together.
- [Git Documentation: git-log](https://git-scm.com/docs/git-log): official reference for `--no-merges` and `--name-only` used to inspect changed paths per non-merge commit.
