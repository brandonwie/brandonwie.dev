---
title: 'A Commit Gate Must Read the Index, Not the Working Tree'
description: 'A pre-commit hook that reads from disk checks the working tree, not the commit. Materializing staged files with git checkout-index and the traps around it.'
date: 2026-08-20T00:00:00.000Z
updated: '2027-01-02'
expanded: true
tags:
  - devops
  - git
  - git-hooks
  - ci
category: devops
draft: false
lang: en
references:
  - url: 'https://git-scm.com/docs/git-checkout-index'
    title: 'git-checkout-index: Git documentation'
    type: official
  - url: 'https://git-scm.com/docs/git-diff#Documentation/git-diff.txt---no-renames'
    title: 'git-diff (--no-renames): Git documentation'
    type: official
  - url: 'https://git-scm.com/docs/git-config#Documentation/git-config.txt-corequotePath'
    title: 'git-config (core.quotePath): Git documentation'
    type: official
  - url: 'https://git-scm.com/docs/git-update-index'
    title: 'git-update-index: Git documentation'
    type: official
  - url: 'https://bun.com/docs/lint'
    title: 'Bun documentation: Linter'
    type: official
  - url: 'https://pre-commit.com/'
    title: 'pre-commit documentation'
    type: official
source_content_hash: 81ea94ddc04842bfec1fc8762f2d8cd4586d06f45324a40575c1b1791b03bbf8
---

I wrote a pre-commit hook to keep generated files byte-identical to their
authored sources. The first version asked Git which files were staged, then read
those files from disk with `fs.readFileSync`. That reads the working tree (the
files on disk), while a commit records the index (Git's staging area).

Those two surfaces match only when nothing is partially staged, which is the
exact case where a commit gate matters. The same problem shows up in any hook
that checks whether two files agree: lockfile against manifest, generated client
against schema, snapshot against fixture, or formatted output against source.

Materializing staged entries into a scratch directory with `git checkout-index`
fixes the core bug without touching the working tree or the stash. Getting that
right still turned up edge cases in how Git lists staged paths, how linters
implement `--staged`, and how verification checks diff against `HEAD`.

## How reading from disk fails in both directions

A working-tree check fails open without any cleverness or bad intent. Suppose a
repository keeps `generated/config.md` synced to `source/config.md`, and an
author updates both files on disk but stages only the generated copy:

```bash
# edit both sides to the same new content
printf 'v2\n' > source/config.md
printf 'v2\n' > generated/config.md
git add generated/config.md       # stage only the generated side
git commit -m "update config"     # gate passes; HEAD is now inverted
```

The two files match on disk, so a hook using `fs.readFileSync` sees zero drift
and exits 0. `HEAD` gets the generated file alone while the authored source stays
on the old version. The hook let through the exact defect it was written to
stop.

The reverse failure is the one developers hit in daily work. Suppose someone
stages a coherent pair of changes, keeps unrelated work-in-progress edits
unstaged in `source/config.md`, and commits. Reading from disk sees the unstaged
edits and refuses a valid commit.

Worse, if the hook tells the author to regenerate the derived file, running that
generator pulls the unstaged edits straight into the generated artifact. False
blocks like this push people to pass `--no-verify` or disable the hook.

## Options for reading staged content

A commit gate has four ways to inspect staged files. Each makes a different
trade-off between working-tree safety and reusing existing check code:

| Approach | Reads the index | Touches working tree or stash | Reuses directory-level checks |
| --- | --- | --- | --- |
| Read files from disk (`fs.readFileSync`) | No | No | Yes |
| Stash unstaged changes before running | Yes | Yes (mutates checkout and `refs/stash`) | Yes |
| Stream blobs with `git show :<path>` | Yes | No | No (single-file stream per process) |
| Materialize with `git checkout-index --prefix` | Yes | No | Yes |

Stashing unstaged changes works. The [pre-commit](https://pre-commit.com/)
framework checks staged files "by temporarily stashing the unstaged changes".
That mutates the checkout and stash stack during commit, which is risky if a
command fails mid-run or another process touches the tree.

Streaming blobs with `git show :<path>` is clean when a hook checks one file in
isolation, such as a secret scanner. When the repository already has a check
script or CI job that compares directories on disk, streaming forces you to
maintain a second copy of the directory comparison.

## Materializing the index into a scratch tree

The option that fit best was materializing the relevant index entries into a
temporary directory with
[`git checkout-index`](https://git-scm.com/docs/git-checkout-index), then
running the repository's existing comparator inside that scratch tree:

```js
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const git = (cwd, args, opts = {}) =>
  execFileSync("git", args, { cwd, encoding: "utf8", ...opts });

const listed = git(root, ["ls-files", "-z", "--", ...dirs]);
const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "gate-")));
try {
  if (listed) {
    git(root, ["checkout-index", `--prefix=${tmp}/`, "-z", "--stdin"], {
      input: listed,
    });
  }
  // run the repository's existing directory comparator inside tmp
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
```

`git ls-files -z -- ...dirs` lists the paths currently tracked in the index for
those directories, separated by NUL bytes (`\0`). Git omits files staged for
deletion and includes newly staged files.

`git checkout-index --prefix=${tmp}/ -z --stdin` writes each staged blob into
the temporary directory without touching the working tree or `refs/stash`.
`git checkout-index` also restores file mode bits from the index, so checks that
verify executable permissions still work inside `tmp`. Calling `fs.realpathSync`
on the temporary path resolves OS symlinks (such as `/var` to `/private/var` on
macOS) so path comparisons stay consistent.

Reading the right surface is half the gate. Two policy choices around it
mattered as much. Scope the check to the file groups staged in the commit, so
drift elsewhere in the repository cannot block an unrelated change. Never
regenerate files on the author's behalf either: if someone edited a generated
file by hand, silently overwriting it throws away their work. Print the
regeneration command and let a human run it.

## Reading the staged path list without dropping files

Materializing the right directories only works if the hook reads the list of
staged paths accurately. Two default settings in `git diff --cached --name-only`
silently drop paths from that list:

| Default | What it does | Fix |
| --- | --- | --- |
| Rename detection on (`diff.renames` defaults to `true`) | Prints only the rename's destination path | `--no-renames` |
| `core.quotePath` on | C-quotes non-ASCII paths (`"caf\303\251.md"`) | `-z` |

Without
[`--no-renames`](https://git-scm.com/docs/git-diff#Documentation/git-diff.txt---no-renames),
moving a file out of a watched directory prints only the destination path outside
that directory. The watched directory stays unmarked, so the gate skips the very
tree the commit broke.

Without `-z`,
[`core.quotePath`](https://git-scm.com/docs/git-config#Documentation/git-config.txt-corequotePath)
wraps paths containing non-ASCII bytes in double quotes and octal escapes. A
prefix check like `file.startsWith("source/")` sees a leading `"` and skips the
path before the hook can inspect it. Both bugs showed up only after I planted
renamed and non-ASCII filenames in tests, not from reading the hook.

### A trap when migrating an existing gate to `-z`

Using `-z` is the right choice for a new hook. Migrating an *existing* hook from
newline-delimited output to `-z` alone introduced a subtle regression.

The mistake was assuming Git quotes every non-ASCII byte, which made `-z` look
strictly tighter. When `core.quotePath` is `false`, Git prints UTF-8 paths raw,
and JavaScript's `String.prototype.trim()` strips `U+00A0` (non-breaking space)
as well as ordinary trailing spaces. So an older hook that trimmed display lines
matched two trailing-whitespace filenames that an exact `-z` parser let through:

| Staged filename | Display line (`core.quotePath = false`) | Old (trimmed display) | `-z` exact |
| --- | --- | --- | --- |
| `app.js` + `U+00A0` | printed raw | match (JS `trim()`) | no match |
| `app.js` + space | printed raw (never quoted) | match | no match |
| `app.js` + tab | quoted (always) | no match | no match |
| `café.js` | printed raw (quoted when `true`) | match (`true`: missed) | match |

Running the old hook beside the new hook caught that gap: testing every
filename under both `core.quotePath` settings, along with three negative
controls (`README.md`, a `"` lookalike, and a `.jsx` lookalike), exposed the
two names `-z` missed. To avoid loosening an existing gate during migration,
keep the old classification alongside the `-z` classification and refuse when
either matches.

## When `git diff` hides working-tree edits

Some hooks rely on a downstream tool that can only read from disk, so they run
`git diff` first to reject partially staged files. That guard has a blind spot:
`git diff` trusts index metadata.

If a file has
[`--skip-worktree`](https://git-scm.com/docs/git-update-index) or
`--assume-unchanged` set with `git update-index`, or carries a cached stat entry
that still matches, working-tree edits disappear from `git diff` altogether. A
later check reading from disk then tests bytes the commit does not hold.

The fix is to hash the working-tree file directly and compare that object ID
against the staged blob ID stored in the index:

```sh
ls_out=$(git ls-files -s -- "$path") || exit 1
index_oid=$(printf '%s\n' "$ls_out" | awk 'NR == 1 && $3 == 0 { print $2 }')
now=$(git hash-object --no-filters -- "$path") || exit 1
if [ -z "$index_oid" ] || [ "$now" != "$index_oid" ]; then
  printf '%s: working-tree bytes differ from the staged blob\n' "$path" >&2
  exit 1
fi
```

`git ls-files -s` prints the staged blob's object ID in its second column (with
stage `0` in the third column for a normal, unconflicted entry), and
`git hash-object --no-filters` hashes the raw bytes on disk. On a file marked
`--skip-worktree`, a diff-based guard went ahead and ran working-tree checks on
the unstaged bytes, while the hash comparison refused the commit and named the
path.

## Do not trust a tool's `--staged` flag without testing it

A tool's built-in `--staged` flag can make the working-tree mistake for you. In
Bun 1.4.4, `bun lint --staged` asked Git for staged file names, then linted the
working-tree bytes on disk. A scratch repository reproduced both failure modes:

| Staged bytes | Working-tree bytes | Bun 1.4.4 `bun lint --staged` |
| --- | --- | --- |
| `{x:1, x:2}` (bug) | `{x:1}` (clean) | exit 0 (false pass) |
| `{x:1}` (clean) | `{x:1, x:2}` (bug) | exit 1 (false block) |

In that version, `bun fmt --staged` was safer only because it refused partially
staged files with exit code 2.

Bun fixed this in 1.5.0. Re-testing on Bun 1.5.0 gave the expected result in
both directions: a staged bug with a clean working tree exits 1, and a clean
staged file with a working-tree bug exits 0. The
[Bun linter docs](https://bun.com/docs/lint) now confirm it: "Bun lints the
staged version, which is what the commit gets."

Even with Bun fixed, the lesson holds for any linter or scanner: treat
`--staged` as a claim about which paths are selected until you test it on a
partially staged file. If a tool reads the working tree, materialize the staged
files and the lint config into a scratch directory with `git checkout-index` and
lint there.

When combining that read-only lint step with `lint-staged`, run it as its own
hook block before `lint-staged` rather than as a `lint-staged` task. A failing
`lint-staged` task triggers its backup-stash revert on the working tree, so a
read-only check inherits the risk of a hard reset and stash restore while gaining
nothing from them.

## The same boundary in verification diffs and `HEAD` baselines

The same split shows up outside pre-commit hooks, in verification scripts and in
tools that read `HEAD`.

### Verifying a regenerated file is unchanged

Suppose a verification script regenerates tracked artifacts and asserts that
nothing changed compared to what is committed:

```bash
# blind to staged changes: working tree and index match after `git add`
git diff --quiet -- reports/

# compares against the commit, and names exact paths
git diff --quiet HEAD -- reports/sample-key.jsonl reports/sample-meta.json
```

With a one-byte append staged on `reports/sample-key.jsonl`, the first command
exited 0 and the second exited 1. Without `HEAD`, `git diff` compares the
working tree against the index, and those two are identical right after
`git add`.

Naming exact paths instead of a directory matters too. A directory pathspec
pulls in unrelated files added later in the same folder, so a new artifact looks
the same as drift in the file you meant to guard.

### Reading from `HEAD` while editing the working tree

The sibling surprise sits one Git surface further back. A baseline linter I ran
checked a committed baseline file and reported that a module now passed an old
exception:

```text
audit-baseline.md: remove size-limit exception for module-a (now passing)
```

Editing `audit-baseline.md` on disk did not clear the reminder. It stayed after
a re-lint, after regenerating downstream files, and after a full re-run.
Checking the linter's source explained why:

```js
function headFile(root, file) {
  return git(root, ["show", `HEAD:${file}`]);
}
```

The message clears on commit, not on edit. Reading from `HEAD` is a defensible
choice, because the committed file is the baseline of record and an uncommitted
edit should not silence a finding. The catch is that the diagnostic reads like a
working-tree instruction.

| Git surface | Command that reads it | When an edit becomes visible |
| --- | --- | --- |
| Working tree | `fs.readFileSync`, bare `git diff` | On file save |
| Index (staging area) | `git checkout-index`, `git show :<path>`, `git diff --cached` | On `git add` |
| `HEAD` | `git show HEAD:<path>`, `git diff HEAD` | On `git commit` |

Whenever a guard appears to ignore a fix you made, check which of these three
surfaces it reads before running it again.

## Why this works, and how to test a commit gate

Materializing staged paths with `git checkout-index` works because the hook
inspects the same tree `git commit` is about to record. Both the fail-open
bypass and the fail-closed WIP block go away, and the working tree and stash
stay untouched.

Testing that contract meant switching to real `git init` fixtures. My first test
suite passed 9/9 while the partial-staging bypass was live, because plain
temporary directories have no Git index. A real Git repository is the only place
a split between the index and the working tree can exist.

I also started proving fail-closed paths with mutation controls: deliberately
break a safeguard in the hook (drop `--no-renames`, drop `-z`, read from disk
instead of the index, or stage a merge conflict) and require the test suite to
go red for each one.

A couple of runtime edge cases needed explicit handling in the hook itself.
During a conflicted merge, `git ls-files` emits one row per merge stage and
`git checkout-index` fails with `is unmerged`. Detect that state up front with
`git ls-files -u` and report the conflicted paths by name. Wrapping every Git
subprocess (`git rev-parse`, `git diff --cached`, `git ls-files`,
`git checkout-index`) in the same error handler keeps a corrupt index from
dumping a raw stack trace instead of one actionable line.

## Practical takeaway

Use `git checkout-index --prefix` materialization when a hook or CI step
compares files against each other and can reuse an existing directory-shaped
comparator. It also helps when linting many staged files with a tool whose
`--staged` flag you cannot rely on: materializing the staged files alongside the
lint config runs the linter once and keeps ignore patterns working.

Skip materialization when a check inspects one file at a time. A secret scanner
or single-file validator can stream `git show :<path>` directly without creating
a temporary tree. Both ESLint and `bun lint` also accept
`--stdin --stdin-filename <path>` (checked with `bun lint --help --all` on Bun
1.5.0), though piping one file per process gets slow as the staged set grows.

Local hooks also have a boundary of their own. As I wrote in
[my note on `git cherry-pick` skipping `pre-commit`](/posts/cherry-pick-skips-pre-commit-hook),
local hooks guard `git commit`, not the branch. Commits still arrive through
clean cherry-picks, rebases, and `--no-verify`. Reading the index makes local
feedback accurate and avoids the false blocks that push people to turn hooks
off, while CI is still the final check.

If you remember one thing: **a commit contains the Git index, not the working
tree.** Check the index, or your gate is validating the wrong commit.

## References

- [`git-checkout-index`](https://git-scm.com/docs/git-checkout-index):
  `--prefix`, `--stdin`, and `-z` for materializing index entries into a scratch
  directory
- [`git-diff` (`--no-renames`)](https://git-scm.com/docs/git-diff#Documentation/git-diff.txt---no-renames):
  rename detection defaults and why `--name-only` prints destination paths
- [`git-config` (`core.quotePath`)](https://git-scm.com/docs/git-config#Documentation/git-config.txt-corequotePath):
  default C-quoting of non-ASCII paths and escaping of control characters
- [`git-update-index`](https://git-scm.com/docs/git-update-index):
  `--skip-worktree` and `--assume-unchanged` bits that hide working-tree edits
  from `git diff`
- [Bun documentation: Linter](https://bun.com/docs/lint): `bun lint --staged`
  behavior in current Bun
- [pre-commit documentation](https://pre-commit.com/): how the pre-commit
  framework isolates staged changes by stashing unstaged edits
