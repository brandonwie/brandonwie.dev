---
title: 'git cherry-pick Skips Your pre-commit Hook, Unless There Is a Conflict'
description: 'A clean git cherry-pick commits without running pre-commit, so a formatter or secret scan can be bypassed without a warning. A table of which Git commands run which hooks, and a two-command fix.'
date: 2026-10-02T00:00:00.000Z
updated: '2026-12-25'
expanded: true
tags:
  - devops
  - git
  - git-hooks
  - husky
category: devops
draft: false
lang: en
references:
  - url: 'https://git-scm.com/docs/githooks'
    title: 'githooks: Git documentation'
    type: official
  - url: 'https://git-scm.com/docs/git-cherry-pick'
    title: 'git-cherry-pick: Git documentation'
    type: official
  - url: 'https://git-scm.com/docs/git-commit'
    title: 'git-commit: Git documentation'
    type: official
  - url: 'https://git-scm.com/docs/git-rebase'
    title: 'git-rebase: Git documentation'
    type: official
  - url: 'https://github.com/git/git/blob/v2.98.0/sequencer.c'
    title: 'Git v2.98.0: sequencer.c'
    type: official
  - url: 'https://typicode.github.io/husky/'
    title: 'Husky documentation'
    type: official
source_content_hash: d75f756be7372b2068fa0dfc6bc956564a7f0848d3d86209339f1bcfb9a42e93
---

I had to move one commit from a shared checkout to a clean worktree, and a
reviewer asked for proof that the moved commit had passed the repository's
pre-commit checks. The obvious command was `git cherry-pick`. It creates a
commit, so I expected it to run the commit hooks. On a clean pick, it does not
run `pre-commit`, and nothing in the output says so.

That matters when `pre-commit` is where a repository keeps its formatter, its
linter or its secret scan. A commit can arrive on a branch through a command
that never ran those checks, and the history looks the same either way.

I went through Git's commands one by one to see which hooks each of them runs,
and then through Git's source to see why. The short answer is a two-command
replacement for the pick. All results are from Git 2.98.0.

## A refused commit gets in through cherry-pick

This `pre-commit` hook refuses any staged line that adds an API key:

```sh
#!/bin/sh
if git diff --cached | grep -q '^+API_KEY='; then
  echo 'pre-commit: secret found, commit refused' >&2
  exit 1
fi
```

A second branch, `side`, holds one commit made before the hook was installed.
That commit adds `config.env` with the line `API_KEY=not-a-real-key`. On `main`,
with the hook in place, I tried the same content two ways:

| Command                                | Hook output                                | Exit code | Result                 |
| -------------------------------------- | ------------------------------------------ | --------- | ---------------------- |
| `git commit` with the same line staged | `pre-commit: secret found, commit refused` | 1         | nothing committed      |
| `git cherry-pick side`                 | none                                       | 0         | `config.env` committed |

The hook works. Cherry-pick never called it.

## Which commands run which hooks

To see the whole picture, I installed a script for every client-side hook that
wrote its own name to a log, then ran each command in a scratch repository. The
table shows the four hooks that `git commit` runs. Rebase and amend also ran
others, such as `post-rewrite`.

| Command                                            | `pre-commit`       | `prepare-commit-msg` | `commit-msg` | `post-commit` |
| -------------------------------------------------- | ------------------ | -------------------- | ------------ | ------------- |
| `git commit`                                       | yes                | yes                  | yes          | yes           |
| `git cherry-pick`, no conflict (also `-x`, `-e`)   | **no**             | yes                  | **no**       | yes           |
| `git revert`, no conflict                          | **no**             | yes                  | **no**       | yes           |
| `git cherry-pick --continue` after a conflict      | yes                | yes                  | yes          | yes           |
| `git rebase`, no conflict                          | **no**             | yes                  | **no**       | yes           |
| `git rebase --continue` after a conflict           | **no**             | yes                  | **no**       | yes           |
| `git commit --amend` after a clean cherry-pick     | yes, 0 files staged | yes                  | yes          | yes           |

Two rows are easy to get wrong.

The first is the conflict case. When a pick stops on a conflict and you finish
it with `git cherry-pick --continue`, all four hooks run. So the answer to "does
cherry-pick run pre-commit?" depends on whether the pick was clean. In a range
of three commits where only the middle one conflicted, only the middle one got a
`pre-commit` run. Rebase does not share this exception: `git rebase --continue`
skipped `pre-commit` after a conflict too.

The second is the amend. Amending the picked commit looks like an easy way to
make the hook run, and the hook does run. But the change is already in `HEAD`,
so nothing is staged. A hook that checks staged files, which is how
[lint-staged](https://github.com/lint-staged/lint-staged) works, has nothing to
check and passes. Only a hook that checks the whole tree does useful work there.

The rebase rows are for the default merge backend. `git am` and
`git rebase --apply` use a different set of hooks (`applypatch-msg`,
`pre-applypatch`, `post-applypatch`). The
[githooks page](https://git-scm.com/docs/githooks) says that "The default
pre-applypatch hook, when enabled, runs the pre-commit hook, if the latter is
enabled."

## Split the pick into two commands

The fix is to let cherry-pick stage the change and let `git commit` create the
commit:

```sh
git cherry-pick --no-commit <sha>
git commit -C <sha>
```

[`--no-commit`](https://git-scm.com/docs/git-cherry-pick) applies the change to
the working tree and the index (the staging area) and stops there.
[`-C <sha>`](https://git-scm.com/docs/git-commit) reuses the message and the
author of the original commit, including the author date. The committer date is
new.

In the demo repository, the second command stops with
`pre-commit: secret found, commit refused` and exit code 1. For a commit that
passes, the log shows all four hooks, and `pre-commit` sees the changed file as
staged, the same as in a normal commit.

Start with nothing else staged. Plain `git cherry-pick` refuses to run when
other changes are in the index. With `--no-commit` it runs, and the next command
commits those changes too.

If the change goes into a new worktree, check first that the hooks exist there.
[Husky](https://typicode.github.io/husky/), a tool that installs Git hooks for
JavaScript projects, is one case. Version 9 points Git at `.husky/_`, a generated
folder that Git ignores. A fresh worktree does not have that folder until the
dependencies are installed, and until then Git commits without running a hook
and without a warning. This command shows whether the hook is there:

```sh
test -x .husky/_/pre-commit && echo "hooks installed"
```

## For a range, let rebase run the check

The two-command form handles one commit at a time. For a branch, I would rather
run the check itself after each replayed commit:

```sh
git rebase --exec 'npm run lint' main
```

Replace `npm run lint` with the command your hook runs. The
[rebase documentation](https://git-scm.com/docs/git-rebase) is explicit about
what a failure does: "Any command that fails will interrupt the rebase, with
exit code 1." The rebase stops at the commit that broke the check. Fix the file
there, run `git add` and `git commit --amend`, then `git rebase --continue`.

Two cautions. By default, Git does not run the failed command again on the fixed
commit. Add `--reschedule-failed-exec` to the first command if you want that.
The command also has to check committed files, because nothing is staged at that
point. A staged-files linter would pass on every commit for the same reason the
amend did.

## Why a clean pick skips the hook

The documentation gives half of the answer. The githooks page says `pre-commit`
"is invoked by git-commit[1], and can be bypassed with the `--no-verify`
option." It does not mention cherry-pick, and the cherry-pick page does not
describe hooks at all.

The other half is in
[`sequencer.c`](https://github.com/git/git/blob/v2.98.0/sequencer.c), the file
that replays commits for cherry-pick, revert and rebase. For a clean pick, Git
first tries to create the commit inside its own process, without starting
`git commit`. That code runs `prepare-commit-msg` and `post-commit` itself and
never calls `pre-commit` or `commit-msg`, which matches the table.

If you pass `-e`, or if that attempt cannot finish, Git starts `git commit`
instead and adds the `-n` option, the short form of `--no-verify`:

```c
if (!(flags & VERIFY_MSG))
        strvec_push(&cmd.args, "-n");
```

Cherry-pick never sets the flag in that condition. An interactive rebase sets it
when it rewords a commit.

A conflicted pick takes another path. `git cherry-pick --continue` starts a
plain `git commit` with no `-n`, so the hooks run as they would for any commit
you make by hand.

So the rule is that `git commit` runs `pre-commit` unless it gets `-n`. A clean
pick either does not start `git commit` or starts it with `-n`. Only a
conflicted pick that you continue starts it without `-n`.

## When this matters

I use the two-command form when a commit has to pass a hook on its way to a new
branch: when I republish a commit from another checkout, or when the original
was made before the hook existed or with `--no-verify`.

Plain `git cherry-pick` is enough when the repository has no commit-time hooks,
or when CI runs the same checks on the result. That second case is the one to aim
for. A local hook gives fast feedback, but anyone can skip it with one option,
and as the table shows, Git skips it in normal use. A check that must hold
belongs in CI as well.

If you remember one thing: **`pre-commit` guards `git commit`, not your
branch.** Commits reach a branch in other ways.

## References

- [githooks](https://git-scm.com/docs/githooks): what invokes `pre-commit` and
  the applypatch hooks
- [git-cherry-pick](https://git-scm.com/docs/git-cherry-pick): `--no-commit`
- [git-commit](https://git-scm.com/docs/git-commit): `-C` and `--no-verify`
- [git-rebase](https://git-scm.com/docs/git-rebase): `--exec`,
  `--reschedule-failed-exec`, merge and apply backends
- [Git v2.98.0, `sequencer.c`](https://github.com/git/git/blob/v2.98.0/sequencer.c):
  where the `-n` is added
