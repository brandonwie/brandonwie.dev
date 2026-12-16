---
title: 'Prove a Squash-Merged Branch Has Nothing Left: git merge-tree, Not git cherry'
description: >-
  After a squash merge, git cherry compares patch IDs and reports branch commits
  as missing. A three-way merge with git merge-tree --write-tree checks the
  content instead.
date: 2026-10-15T00:00:00.000Z
updated: '2026-12-17'
tags:
  - devops
  - transferable
category: devops
draft: false
lang: en
expanded: true
references:
  - url: 'https://git-scm.com/docs/git-merge-tree'
    title: git-merge-tree — --write-tree mode and exit status
    type: official
  - url: 'https://git-scm.com/docs/git-cherry'
    title: git-cherry
    type: official
source_content_hash: 66d3a801ea2498e051a24777a432cbabf319c1e09360e9e9833c3aade2b71314
---

After a pull request is squash-merged, the branch it came from is still there. `git branch -d` refuses to delete it once its remote branch is gone (deleted on merge and pruned by `git fetch --prune`), and `git cherry` lists every commit on it as missing from `main`. Both signals say "unmerged work", and both can be wrong. Deleting with `git branch -D` on that evidence is a guess, and sometimes the branch really does hold work nobody merged.

I needed a way to answer the actual question: does this branch hold any content that `main` lacks? After a squash, the tools that compare commit identity cannot answer it, so I check content instead, with checks built on `git merge-tree --write-tree`. The outputs below come from a synthetic reproduction on Git 2.56.1. The `gh` step needs a real GitHub pull request, so it is shown as a template.

## The symptom on a synthetic repository

The reproduction is small. `main` starts with two files. A branch named `feature` adds `a.txt`, adds `b.txt`, and changes `config.txt`, in three commits. A second branch, `single`, adds one file in one commit. Both are squash-merged into `main`, and then `main` changes `config.txt` once more.

Now ask Git about `feature`:

```text
$ git branch -d feature
error: the branch 'feature' is not fully merged

$ git cherry origin/main feature
+ 60b0963dc1f4aca2a2a338b1e06c7390679928a2
+ 243f7ed0cec565a93c6e4a2a15f8b1cac24fa61f
+ d595d8194292aa636c379c09b039101788f758af
```

In `git cherry` output, `+` marks a commit with no equivalent upstream. All three commits get it, although `main` contains every change they made.

The one-commit branch behaves differently:

```text
$ git cherry origin/main single
- 2e5248688041e824a160c9b656ed999c9fdba0f5
```

A squash of one commit produces the same patch as that commit, so `git cherry` finds the match and prints `-`. The misleading all-`+` result is a multi-commit problem, which is the common case for a feature branch.

## Why patch IDs cannot see through a squash

The [git-cherry documentation](https://git-scm.com/docs/git-cherry) states how it decides: "The equivalence test is based on the diff, after removing whitespace and line numbers." That hash of a diff is called a patch ID. `git log --cherry-pick` relies on the same idea.

A squash merge takes a branch's three diffs and lands them as one combined diff. No single branch commit has the patch of the combined commit, so none of them gets a match. A cherry-pick onto a base that has moved can change the patch too.

Comparing whole-branch diffs does not fully fix this either. In the next reproduction, a branch changes line 5 of a file and adds a second file, and while it waits, another change on `main` edits line 3 of the same file. The squash then lands on the new `main`:

```bash
git diff "$base" topic          | git patch-id --stable   # 6aef8f1c...
git diff "$squash^" "$squash"   | git patch-id --stable   # 72d6037b...
```

Line 3 sits inside the diff's context around line 5, so the squash's diff carries different context lines than the branch's diff. The two patch IDs differ, and no content was lost. Patch IDs answer "is this the same change?", and the cleanup question is "is this content already in `main`?".

## Proof 1: merge the branch into main in memory

`git merge-tree --write-tree` answers the content question. Per the [git-merge-tree documentation](https://git-scm.com/docs/git-merge-tree), it "does not make any new commits and does not read from or write to either the working tree or index". It runs a real three-way merge and prints the resulting tree's object ID on its first line. The `--write-tree` mode needs Git 2.38 or later.

If merging a branch into `main` produces a tree that equals `main`'s tree, the branch adds nothing. The loop below compares the two trees by path:

```bash
git fetch origin --prune
for b in feature single; do
  t=$(git merge-tree --write-tree origin/main "$b" | head -1)
  git diff --name-only origin/main "$t" -- . ':(exclude)config.txt'
done
```

Any path that `git diff` prints is content that only the branch has. Empty output means there is none. On the reproduction, both branches print nothing.

The `:(exclude)config.txt` part is there because of the next problem.

## Proof 2: a conflict is not unique content

`main` changed `config.txt` again after the squash, so merging `feature` into `main` conflicts on that file:

```text
$ git merge-tree --write-tree origin/main feature
4e455e714fe8a046f239c3b9d08568b013e94bfb
100644 7534ecbd417967c32dbb58cf0930326ad936e54d 1	config.txt
100644 794e2c7b2193bc6a7f944366504bdc8cf592c7a7 2	config.txt
100644 30509e3b2a5ae06bf285ec5511b60cb66aaecd45 3	config.txt

Auto-merging config.txt
CONFLICT (content): Merge conflict in config.txt
```

The command exits 1 here. The documentation says that when the merge has conflicts, the exit status is 1, so a non-zero exit is not by itself a sign of unique content. The written tree holds conflict markers in `config.txt`, which is why the path diff above excludes it. Adding `--name-only` lists the conflicted paths by name instead of as stage lines. The output still starts with the tree ID and ends with the messages, so add `--no-messages` and drop the first line to get only the paths:

```bash
git merge-tree --write-tree --name-only --no-messages origin/main "$b" | tail -n +2
```

That is an easy way to build the exclude list.

Conflicted paths need their own check. Each one is listed with stage numbers: `1` is the merge base, `2` is "ours" (`main`), and `3` is "theirs" (the branch). If the stage-3 blob is a version of the file that `main` already had at some point, the branch holds only an older copy:

```text
$ git rev-parse feature:config.txt
30509e3b2a5ae06bf285ec5511b60cb66aaecd45

$ git log --format=%h origin/main -- config.txt | while read c; do
>   echo "$c $(git rev-parse "$c:config.txt")"; done
609ecc6 794e2c7b2193bc6a7f944366504bdc8cf592c7a7
8620622 30509e3b2a5ae06bf285ec5511b60cb66aaecd45
4c0ad80 7534ecbd417967c32dbb58cf0930326ad936e54d
```

The branch's blob `30509e3` is the version `main` held at the squash commit `8620622`. Nothing in `config.txt` is unique to the branch. A stage-3 blob that matches an earlier version of the file on the merged pull request's head also qualifies. That variant is not reproduced here.

## Proof 3: commits pushed after the merge

A squash merge only carries the commits the pull request had when it merged. If someone pushes to the branch afterwards, those commits never reached `main`. In the reproduction, one more commit on `feature` adds `late.txt`, and Proof 1 catches it:

```text
$ git diff --name-only origin/main "$t" -- . ':(exclude)config.txt'
late.txt
```

To name the commits instead of the paths, compare the branch with the head the pull request had when it merged. On GitHub, `gh pr view <n> --json headRefOid` returns that commit. Any commit outside it never reached the squash:

```text
$ git log --oneline <headRefOid>..feature
251e789 post-merge wrap
```

This is the case where deleting would have lost work. When I ran this check on four leftover branches in one of my own repositories, three came back empty and one held two commits pushed after the merge, so that one stayed.

## Proof 4: branch tips in the middle of a pull request

Review branches often point at a commit the pull request later moved past. Such a tip equals no merged head, so an exact match fails, yet everything in it was merged. The test that works is containment: is the tip an ancestor of a merged pull request's head?

GitHub keeps each pull request's head at `refs/pull/<n>/head`, a GitHub-specific ref that a normal clone does not fetch. You can fetch it as objects only, without creating any local ref:

```bash
git fetch --no-write-fetch-head origin refs/pull/<n>/head
tip=$(git rev-parse review-round1)
git merge-base --is-ancestor "$tip" <headRefOid> && echo "contained"
```

In a reproduction, a local bare repository stood in for the remote, with a `refs/pull/1/head` ref pushed to it. A fresh clone did not have the head commit, the fetch brought it in, and `git for-each-ref` showed no new ref and no `FETCH_HEAD` file. A tip two commits behind the head printed `contained`. The branch with the post-merge commit did not.

Stacked pull requests need one more condition. A tip can sit inside a later pull request's head, so that pull request's base must also be `main`, and its merge commit must be an ancestor of `main`. A stacked setup is not reproduced here.

## Proof 5: an exact check for one known squash

When you know which squash commit absorbed the branch, there is a stricter proof. Merge the branch tip with the squash's parent, which is `main` immediately before the squash. If the result equals the squash commit's tree, the squash holds exactly the branch's content:

```bash
t=$(git merge-tree --write-tree "$squash^" topic)
[ "$t" = "$(git rev-parse "$squash^{tree}")" ] && echo "squash = parent + branch"
```

On the patch-ID reproduction above, where another change landed between the branch base and the squash, this prints `squash = parent + branch`, even though the two patch IDs differ. As a negative check in the reproduction, a commit on the same parent took the file change but dropped the branch's new file. Its tree did not match.

## A trap: an object in the database is not preserved content

A shortcut that looks like proof is `git cat-file -e <blob>`, which succeeds when the object exists. But `git add` alone writes a blob, so a file that is only staged passes too:

```text
$ git cat-file -e "$blob" && echo "exists"
exists
$ git rev-list --objects main | grep -q "^$blob" || echo "not reachable from main"
not reachable from main
```

In one cleanup of my own repository, 11 staged files were read as already committed elsewhere this way, and no commit held them. The check that counts is whether the blob or tree is among the objects the base reaches, which `git rev-list --objects origin/main` lists.

## Deleting safely once the proof holds

Per the [git-branch documentation](https://git-scm.com/docs/git-branch), `-d` requires the branch to be fully merged in its upstream branch, or in `HEAD` if it has no upstream. Once the remote branch is deleted and pruned, `-d` compares the branch with `HEAD` and refuses a squash-merged branch, so the delete has to be forced. If the remote branch still exists, `-d` compares against it instead and deletes the branch with a warning. Either way, I make the delete reversible and conditional with `git update-ref`.

Unlike `git branch -D`, `update-ref -d` does not refuse a branch that is checked out in another worktree. Check for that first, and skip the branch when the check matches:

```bash
if git worktree list --porcelain | grep -qx "branch refs/heads/review-round1"; then
  echo "review-round1 is checked out in a worktree, skipping"
else
  tip=$(git rev-parse review-round1)
  git update-ref "refs/git-cleanup/$(date +%F)/review-round1" "$tip" ""  # backup; fails if it exists
  git update-ref -d refs/heads/review-round1 "$tip"                      # delete only if unchanged
fi
```

The empty old value in the backup command requires that the ref does not exist yet, and a second run fails with `reference already exists`. The delete command removes the branch only if it still points at `$tip`. In the reproduction, a wrong expected value made it refuse with a `cannot lock ref` error that named both object IDs, so a branch that moved after the check fails closed. Recovery is `git branch <name> <backup ref or oid>`, which restored the branch in the reproduction.

## Which check answers which question

| Question | Check | Commit identity or content |
| --- | --- | --- |
| Same commits upstream? | `git branch -d`, `git cherry` | Identity |
| Does the branch add any path? | Proof 1, `merge-tree` against `main` | Content |
| Is a conflict only an older version? | Proof 2, stage-3 blob in `main`'s history | Content |
| Anything pushed after the merge? | Proof 3, `<headRefOid>..branch` | Identity, by design |
| Is a mid-PR tip merged? | Proof 4, ancestor of a merged head | Identity, by design |
| Did one squash take the whole branch? | Proof 5, tree equality | Content |

## When this applies

These checks are for branch cleanup after squash merges or cherry-pick landings, before `git branch -D` or a remote branch delete. They also tell you whether a stale feature branch still holds work worth landing.

They are unnecessary in merge-commit or fast-forward workflows. There, the branch commits are in `main` by identity, and `git branch -d` or `git merge-base --is-ancestor` answers the question directly. They also prove nothing about who is using a branch. A branch checked out in another worktree or by another person can be empty of unique content and still in use.

## Takeaway

After a squash or a cherry-pick, the commits on a branch and the content in `main` stop matching, so tools that compare commits or patches report work as missing when it is not. A three-way merge in memory with `git merge-tree --write-tree`, plus a check of conflicted blobs and of commits pushed after the merge, answers whether anything is left. When nothing is, a backup ref and a conditional `git update-ref -d` keep the delete undoable.

## References

- [git-merge-tree](https://git-scm.com/docs/git-merge-tree): official documentation for the `--write-tree` mode, its output format with conflict stages, `--name-only`, and the exit status on conflicts.
- [git-cherry](https://git-scm.com/docs/git-cherry): official documentation stating that commit equivalence is based on the diff, and the meaning of the `+` and `-` markers.
