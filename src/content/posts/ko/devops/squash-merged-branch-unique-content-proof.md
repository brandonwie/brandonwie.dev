---
title: 'squash merge된 branch에 남은 게 없다는 증명: git cherry 말고 git merge-tree'
description: >-
  squash merge 뒤에는 git cherry가 patch ID를 비교해서 branch의 commit이 빠졌다고
  알려요. git merge-tree --write-tree로 three-way merge를 해 보면 내용을 직접 확인할 수 있어요.
date: 2026-10-15T00:00:00.000Z
updated: '2026-12-17'
tags:
  - devops
  - transferable
category: devops
draft: false
lang: ko
source_lang: en
source_slug: squash-merged-branch-unique-content-proof
source_updated: '2026-12-17'
translation_date: '2026-12-17'
---

pull request를 squash merge하고 나도 원래 branch는 그대로 남아 있어요. remote branch가 사라지고 나면(merge할 때 지워지고 `git fetch --prune`으로 정리된 뒤) `git branch -d`는 이 branch를 지우려 하지 않고, `git cherry`는 branch의 commit이 전부 `main`에 없다고 보여줘요. 두 신호 모두 "merge되지 않은 작업"이 있다고 말하지만, 둘 다 틀릴 수 있어요. 이런 근거만 믿고 `git branch -D`로 지우는 건 짐작에 기대는 일이에요. 게다가 가끔은 정말로 아무도 merge하지 않은 작업이 branch에 남아 있기도 해요.

제가 알고 싶었던 건 하나였어요. 이 branch에 `main`에는 없는 내용이 있는가? squash 뒤에는 commit identity를 비교하는 도구로 이 질문에 답할 수 없어요. 대신 `git merge-tree --write-tree`를 바탕으로 한 검사로 내용을 직접 확인해요. 아래 출력은 Git 2.56.1에서 만든 합성 재현(synthetic reproduction)에서 나온 결과예요. `gh` 단계는 실제 GitHub pull request가 있어야 해서 template 형태로만 보여드려요.

## 합성 repository에서 본 증상

재현 환경은 작아요. `main`에는 처음에 file이 두 개 있어요. `feature`라는 branch는 commit 세 개에 걸쳐 `a.txt`와 `b.txt`를 추가하고 `config.txt`를 고쳐요. 두 번째 branch인 `single`은 commit 하나로 file 하나를 추가해요. 두 branch 모두 `main`에 squash merge하고, 그다음 `main`에서 `config.txt`를 한 번 더 고쳐요.

이제 `feature`가 어떤 상태인지 Git에게 물어봐요.

```text
$ git branch -d feature
error: the branch 'feature' is not fully merged

$ git cherry origin/main feature
+ 60b0963dc1f4aca2a2a338b1e06c7390679928a2
+ 243f7ed0cec565a93c6e4a2a15f8b1cac24fa61f
+ d595d8194292aa636c379c09b039101788f758af
```

`git cherry` 출력에서 `+`는 upstream에 대응하는 commit이 없다는 표시예요. `main`에는 이 commit들이 바꾼 내용이 전부 들어 있는데도 세 commit 모두 `+`가 붙어요.

commit이 하나뿐인 branch는 다르게 나와요.

```text
$ git cherry origin/main single
- 2e5248688041e824a160c9b656ed999c9fdba0f5
```

commit 하나를 squash하면 그 commit과 똑같은 patch가 나와요. `git cherry`도 짝을 찾아 `-`를 출력해요. 전부 `+`로 나오는 헷갈리는 결과는 commit이 여러 개일 때 생기는 문제예요. 그리고 feature branch는 보통 commit이 여러 개예요.

## patch ID로는 squash 너머를 볼 수 없는 이유

[git-cherry 문서](https://git-scm.com/docs/git-cherry)는 판단 방식을 이렇게 밝혀요. "The equivalence test is based on the diff, after removing whitespace and line numbers." 이렇게 diff를 hash한 값을 patch ID라고 불러요. `git log --cherry-pick`도 같은 방식에 기대요.

squash merge는 branch의 diff 세 개를 합친 diff 하나로 반영해요. 합친 commit과 같은 patch를 가진 branch commit은 하나도 없으니, 어느 commit도 짝을 찾지 못해요. 이미 앞으로 나아간 base 위에 cherry-pick해도 patch가 달라질 수 있어요.

branch 전체의 diff끼리 비교해도 이 문제가 완전히 풀리지는 않아요. 다음 재현에서는 branch가 어떤 file의 5번째 줄을 고치고 file을 하나 더 추가해요. 이 branch가 기다리는 동안 `main`에 들어온 다른 변경이 같은 file의 3번째 줄을 고쳐요. 그 뒤 squash가 새 `main` 위에 반영돼요.

```bash
git diff "$base" topic          | git patch-id --stable   # 6aef8f1c...
git diff "$squash^" "$squash"   | git patch-id --stable   # 72d6037b...
```

3번째 줄이 5번째 줄 주변의 diff context 안에 들어 있다 보니, squash의 diff에는 branch의 diff와 다른 context 줄이 들어가요. 잃어버린 내용이 없는데도 두 patch ID가 달라요. patch ID는 "같은 변경인가?"에 답하고, branch를 정리할 때 필요한 질문은 "이 내용이 이미 `main`에 있는가?"예요.

## 증명 1: branch를 memory 안에서 main에 merge하기

`git merge-tree --write-tree`가 내용에 대한 질문에 답해줘요. [git-merge-tree 문서](https://git-scm.com/docs/git-merge-tree)에 따르면 이 명령은 "does not make any new commits and does not read from or write to either the working tree or index"예요. 실제 three-way merge를 실행하고, 결과 tree의 object ID를 첫 줄에 출력해요. `--write-tree` mode는 Git 2.38 이상에서 쓸 수 있어요.

branch를 `main`에 합친 결과가 `main`과 똑같다면, 그 branch가 새로 보태는 내용은 없어요. 아래 반복문은 두 결과를 경로별로 비교해요.

```bash
git fetch origin --prune
for b in feature single; do
  t=$(git merge-tree --write-tree origin/main "$b" | head -1)
  git diff --name-only origin/main "$t" -- . ':(exclude)config.txt'
done
```

`git diff`가 출력하는 경로는 모두 branch에만 있는 내용이에요. 아무것도 출력하지 않으면 그런 내용이 없다는 뜻이에요. 재현 환경에서는 두 branch 모두 아무것도 출력하지 않았어요.

`:(exclude)config.txt`가 들어간 이유는 바로 다음 문제 때문이에요.

## 증명 2: conflict가 곧 고유한 내용은 아니에요

squash 뒤에 `main`이 `config.txt`를 다시 고쳤기 때문에, `feature`를 `main`에 merge하면 이 file에서 conflict가 나요.

```text
$ git merge-tree --write-tree origin/main feature
4e455e714fe8a046f239c3b9d08568b013e94bfb
100644 7534ecbd417967c32dbb58cf0930326ad936e54d 1	config.txt
100644 794e2c7b2193bc6a7f944366504bdc8cf592c7a7 2	config.txt
100644 30509e3b2a5ae06bf285ec5511b60cb66aaecd45 3	config.txt

Auto-merging config.txt
CONFLICT (content): Merge conflict in config.txt
```

이때 명령은 exit code 1로 끝나요. 문서에 따르면 merge에 conflict가 있으면 exit status가 1이에요. 그러니 0이 아닌 exit만으로 고유한 내용이 있다고 볼 수는 없어요. 출력된 tree의 `config.txt`에는 conflict marker가 들어 있어서, 위의 경로 diff에서 이 file을 뺐어요. `--name-only`를 붙이면 conflict가 난 경로를 stage 줄 대신 이름으로 보여줘요. 출력은 여전히 tree ID로 시작해서 메시지로 끝나요. 그래서 경로만 얻으려면 `--no-messages`를 더하고 첫 줄을 버려요.

```bash
git merge-tree --write-tree --name-only --no-messages origin/main "$b" | tail -n +2
```

제외 목록은 이렇게 만들면 간단해요.

conflict가 난 경로는 따로 확인해야 해요. 각 경로는 stage 번호와 함께 나와요. `1`은 merge base, `2`는 "ours"(`main`), `3`은 "theirs"(branch)예요. stage 3의 blob이 `main`이 한때 가졌던 file 버전과 같다면, branch에는 예전 사본만 남아 있는 거예요.

```text
$ git rev-parse feature:config.txt
30509e3b2a5ae06bf285ec5511b60cb66aaecd45

$ git log --format=%h origin/main -- config.txt | while read c; do
>   echo "$c $(git rev-parse "$c:config.txt")"; done
609ecc6 794e2c7b2193bc6a7f944366504bdc8cf592c7a7
8620622 30509e3b2a5ae06bf285ec5511b60cb66aaecd45
4c0ad80 7534ecbd417967c32dbb58cf0930326ad936e54d
```

branch의 blob `30509e3`은 squash commit `8620622` 시점에 `main`이 가졌던 버전이에요. `config.txt`에서 branch에만 있는 내용은 없어요. stage 3의 blob이 merge된 pull request head에 있던 이 file의 이전 버전과 같을 때도 마찬가지로 인정돼요. 이 경우는 여기서 재현하지 않았어요.

## 증명 3: merge 뒤에 push된 commit

squash merge에는 merge하던 순간 pull request에 있던 commit만 들어가요. 그 뒤에 누군가 branch에 push했다면, 그 commit은 `main`에 들어가지 못했어요. 재현 환경에서 `feature`에 `late.txt`를 추가하는 commit을 하나 더 만들면 증명 1이 이를 잡아내요.

```text
$ git diff --name-only origin/main "$t" -- . ':(exclude)config.txt'
late.txt
```

경로 대신 commit을 확인하려면 branch를 merge 당시 pull request의 head와 비교해요. GitHub에서는 `gh pr view <n> --json headRefOid`가 그 commit을 돌려줘요. 그 범위 밖에 있는 commit은 squash에 들어가지 못한 거예요.

```text
$ git log --oneline <headRefOid>..feature
251e789 post-merge wrap
```

지웠다면 작업을 잃었을 경우가 바로 이거예요. 제 repository 하나에 남아 있던 branch 네 개에 이 검사를 돌려보니, 세 개는 빈 결과가 나왔고 하나에는 merge 뒤에 push한 commit이 두 개 있었어요. 그 branch는 지우지 않고 남겨뒀어요.

## 증명 4: pull request 중간 지점을 가리키는 branch tip

review용 branch는 pull request가 나중에 더 진행하면서 지나쳐 간 commit을 가리키는 경우가 많아요. 이런 tip은 merge된 어떤 head와도 같지 않아서 정확히 일치하는지 보는 검사는 실패해요. 하지만 그 안의 내용은 모두 merge됐어요. 이때 통하는 검사는 포함 여부예요. tip이 merge된 pull request head의 ancestor인지 보는 거죠.

GitHub은 pull request마다 마지막 head를 `refs/pull/<n>/head`에 보관해요. GitHub에만 있는 ref라서 일반적인 clone으로는 받아 오지 않아요. 로컬에 ref를 새로 만들지 않고 object만 가져오는 방법도 있어요.

```bash
git fetch --no-write-fetch-head origin refs/pull/<n>/head
tip=$(git rev-parse review-round1)
git merge-base --is-ancestor "$tip" <headRefOid> && echo "contained"
```

재현에서는 local bare repository가 remote 역할을 맡았고, 여기에 `refs/pull/1/head` ref를 push해 뒀어요. 새로 clone한 repository에는 head commit이 없었고, fetch하자 들어왔어요. `git for-each-ref`로 보니 새 ref도, `FETCH_HEAD` file도 생기지 않았어요. head보다 commit 두 개 뒤에 있는 tip은 `contained`를 출력했어요. merge 뒤에 commit이 추가된 branch는 출력하지 않았어요.

stacked pull request에는 조건이 하나 더 필요해요. tip이 나중 pull request의 head 안에 들어 있을 수도 있어요. 이때는 그 pull request의 base도 `main`이어야 하고, 그 merge commit도 `main`의 ancestor여야 해요. stacked 구성은 여기서 재현하지 않았어요.

## 증명 5: 알고 있는 squash 하나에 대한 정확한 검사

어느 squash commit이 branch를 흡수했는지 안다면 더 엄격하게 증명하는 방법이 있어요. branch tip을 squash의 parent, 즉 squash 바로 앞의 `main`과 합쳐 봐요. 그 결과가 squash commit의 tree와 같다면, squash에는 branch의 내용이 빠짐없이 그대로 들어 있는 거예요.

```bash
t=$(git merge-tree --write-tree "$squash^" topic)
[ "$t" = "$(git rev-parse "$squash^{tree}")" ] && echo "squash = parent + branch"
```

앞의 patch ID 재현처럼 branch base와 squash 사이에 다른 변경이 들어온 경우에도, 두 patch ID는 다르지만 이 검사는 `squash = parent + branch`를 출력해요. 재현에서 반대 경우도 확인했어요. 같은 parent 위에서 file 변경은 반영하고 branch의 새 file은 빠뜨린 commit을 만들었더니 tree가 일치하지 않았어요.

## 함정: database에 object가 있다고 내용이 보존된 건 아니에요

증명처럼 보이는 지름길로 `git cat-file -e <blob>`이 있어요. object가 있으면 성공하는 명령이에요. 그런데 `git add`만 해도 blob이 만들어지기 때문에, stage만 해 둔 file도 이 검사를 통과해요.

```text
$ git cat-file -e "$blob" && echo "exists"
exists
$ git rev-list --objects main | grep -q "^$blob" || echo "not reachable from main"
not reachable from main
```

제 repository를 정리하던 어느 날, stage만 된 file 11개가 이 방식 때문에 이미 다른 곳에 commit된 것으로 읽혔어요. 실제로는 어떤 commit에도 들어 있지 않았어요. 의미 있는 검사는 base에서 도달할 수 있는 object 중에 그 blob이나 tree가 있는지 보는 거예요. 그 목록은 `git rev-list --objects origin/main`이 보여줘요.

## 증명이 끝나면 안전하게 지우기

[git-branch 문서](https://git-scm.com/docs/git-branch)에 따르면 `-d`는 branch가 upstream branch에, upstream이 없으면 `HEAD`에 완전히 merge돼 있어야 해요. remote branch를 지우고 prune한 뒤에는 `-d`가 branch를 `HEAD`와 비교하고, squash merge된 branch는 지우지 않아요. 그래서 강제로 지워야 해요. remote branch가 아직 있으면 `-d`는 대신 그 branch와 비교하고, 경고를 띄운 채 branch를 지워요. 어느 쪽이든 저는 `git update-ref`로 삭제를 되돌릴 수 있게 하고, 조건도 걸어 둬요.

`git branch -D`와 달리 `update-ref -d`는 다른 worktree에서 checkout된 branch도 거부하지 않아요. 그러니 이것부터 확인하고, 해당하면 그 branch는 건너뛰어요.

```bash
if git worktree list --porcelain | grep -qx "branch refs/heads/review-round1"; then
  echo "review-round1 is checked out in a worktree, skipping"
else
  tip=$(git rev-parse review-round1)
  git update-ref "refs/git-cleanup/$(date +%F)/review-round1" "$tip" ""  # backup; fails if it exists
  git update-ref -d refs/heads/review-round1 "$tip"                      # delete only if unchanged
fi
```

backup 명령에서 old value를 비워 두면 그 ref가 아직 없어야만 성공해요. 두 번째로 실행하면 `reference already exists`로 실패해요. 삭제 명령은 branch가 여전히 `$tip`을 가리킬 때만 branch를 지워요. 재현에서 기대값을 틀리게 주자 두 object ID를 모두 적은 `cannot lock ref` 오류를 내며 거부했어요. 덕분에 검사 뒤에 branch가 움직였다면 삭제는 안전한 쪽으로 실패해요. 복구는 `git branch <name> <backup ref or oid>`로 하고, 재현에서도 이 명령으로 branch를 되살렸어요.

## 어떤 검사가 어떤 질문에 답하는지

| 질문 | 검사 | commit identity인가, 내용인가 |
| --- | --- | --- |
| upstream에 같은 commit이 있는가? | `git branch -d`, `git cherry` | identity |
| branch가 더하는 경로가 있는가? | 증명 1, `main` 대상 `merge-tree` | 내용 |
| conflict가 예전 버전일 뿐인가? | 증명 2, `main` 기록 속 stage 3 blob | 내용 |
| merge 뒤에 push된 것이 있는가? | 증명 3, `<headRefOid>..branch` | identity(의도된 설계) |
| pull request 중간의 tip이 merge됐는가? | 증명 4, merge된 head의 ancestor | identity(의도된 설계) |
| squash 하나가 branch 전체를 담았는가? | 증명 5, tree 일치 | 내용 |

## 언제 쓰면 되는지

이 검사들은 squash merge나 cherry-pick으로 반영한 뒤 `git branch -D`나 remote branch 삭제를 하기 전에 branch를 정리할 때 써요. 오래된 feature branch에 아직 반영할 만한 작업이 남아 있는지 판단할 때도 쓸모가 있어요.

merge commit이나 fast-forward workflow에서는 필요 없어요. 이런 workflow에서는 branch commit이 identity 그대로 `main`에 들어가서, `git branch -d`나 `git merge-base --is-ancestor`로 바로 답이 나와요. 그리고 이 검사들은 누가 branch를 쓰고 있는지는 알려주지 않아요. 다른 worktree나 다른 사람이 checkout한 branch는 고유한 내용이 없어도 여전히 쓰이고 있을 수 있어요.

## 정리

squash나 cherry-pick을 하고 나면 branch의 commit과 `main`의 내용이 더는 맞아떨어지지 않아요. 그래서 commit이나 patch를 비교하는 도구는 빠진 작업이 없는데도 빠졌다고 알려요. `git merge-tree --write-tree`로 memory 안에서 three-way merge를 해 보고, conflict가 난 blob과 merge 뒤에 push된 commit까지 확인하면 남은 게 있는지 알 수 있어요. 남은 게 없다면 backup ref와 조건부 `git update-ref -d`로 삭제를 되돌릴 수 있게 해 두면 돼요.

## 참고 자료

- [git-merge-tree](https://git-scm.com/docs/git-merge-tree): `--write-tree` mode, conflict stage가 함께 나오는 출력 형식, `--name-only`, conflict가 났을 때의 exit status를 설명하는 공식 문서예요.
- [git-cherry](https://git-scm.com/docs/git-cherry): commit의 동등성을 diff 기준으로 판단한다는 점과 `+`, `-` marker의 의미를 설명하는 공식 문서예요.
