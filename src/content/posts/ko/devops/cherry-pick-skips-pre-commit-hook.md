---
title: 'git cherry-pick은 conflict가 없으면 pre-commit hook을 건너뛰어요'
description: 'conflict 없이 끝난 git cherry-pick은 pre-commit을 실행하지 않아요. 그래서 formatter나 secret 검사를 경고도 없이 건너뛸 수 있어요. 어떤 Git 명령이 어떤 hook을 실행하는지 표로 정리하고, 명령 두 개로 푸는 방법을 소개해요.'
date: 2026-10-02T00:00:00.000Z
updated: '2026-12-25'
tags:
  - devops
  - git
  - git-hooks
  - husky
category: devops
draft: false
lang: ko
source_lang: en
source_slug: cherry-pick-skips-pre-commit-hook
source_updated: '2026-12-25'
translation_date: '2026-12-25'
---

여럿이 쓰는 checkout에 있던 commit 하나를 깨끗한 worktree로 옮겨야 했어요. reviewer는 옮긴 commit이 저장소의 pre-commit 검사를 통과했다는 증거를 달라고 했고요. 가장 먼저 떠오른 명령은 `git cherry-pick`이었어요. commit을 만드는 명령이니 commit hook도 당연히 실행될 줄 알았어요. 그런데 conflict 없이 끝나면 `pre-commit`은 실행되지 않아요. 출력 어디에도 그런 말이 없어요.

formatter나 linter, secret 검사를 `pre-commit`에 맡겨 둔 저장소라면 그냥 넘길 일이 아니에요. 검사를 한 번도 거치지 않은 commit이 branch에 들어올 수 있는데, 기록만 봐서는 구분할 수 없거든요.

그래서 어떤 Git 명령이 어떤 hook을 실행하는지 하나씩 돌려 보고, 이유는 Git 소스에서 찾아봤어요. 결론부터 말하면 cherry-pick을 명령 두 개로 나누면 돼요. 아래 결과는 모두 Git 2.98.0에서 확인했어요.

## 거부된 commit이 cherry-pick으로는 들어와요

아래 `pre-commit` hook은 API key를 추가하는 줄이 stage에 있으면 commit을 거부해요.

```sh
#!/bin/sh
if git diff --cached | grep -q '^+API_KEY='; then
  echo 'pre-commit: secret found, commit refused' >&2
  exit 1
fi
```

`side`라는 branch에는 hook을 설치하기 전에 만든 commit이 하나 있어요. `API_KEY=not-a-real-key`라는 줄이 담긴 `config.env`를 추가하는 commit이에요. hook이 설치된 `main`에서 같은 내용을 두 가지 방법으로 넣어 봤어요.

| 명령                               | hook 출력                                  | 종료 코드 | 결과                       |
| ---------------------------------- | ------------------------------------------ | --------- | -------------------------- |
| 같은 줄을 stage에 올리고 `git commit` | `pre-commit: secret found, commit refused` | 1         | commit되지 않음            |
| `git cherry-pick side`             | 없음                                       | 0         | `config.env`가 commit됨    |

hook은 멀쩡해요. cherry-pick이 부르지 않았을 뿐이에요.

## 명령마다 실행되는 hook이 달라요

한눈에 비교하려고 client 쪽 hook마다 자기 이름을 log에 남기는 script를 넣었어요. 그다음 연습용 저장소에서 명령을 하나씩 실행했어요. 표에는 `git commit`이 실행하는 hook 네 개만 담았어요. rebase와 amend는 `post-rewrite` 같은 다른 hook도 실행해요.

| 명령                                                | `pre-commit`           | `prepare-commit-msg` | `commit-msg` | `post-commit` |
| --------------------------------------------------- | ---------------------- | -------------------- | ------------ | ------------- |
| `git commit`                                        | 실행                   | 실행                 | 실행         | 실행          |
| `git cherry-pick`, conflict 없음(`-x`, `-e`도 같음) | **건너뜀**             | 실행                 | **건너뜀**   | 실행          |
| `git revert`, conflict 없음                         | **건너뜀**             | 실행                 | **건너뜀**   | 실행          |
| conflict 해결 뒤 `git cherry-pick --continue`       | 실행                   | 실행                 | 실행         | 실행          |
| `git rebase`, conflict 없음                         | **건너뜀**             | 실행                 | **건너뜀**   | 실행          |
| conflict 해결 뒤 `git rebase --continue`            | **건너뜀**             | 실행                 | **건너뜀**   | 실행          |
| conflict 없는 cherry-pick 뒤 `git commit --amend`   | 실행, stage된 file 0개 | 실행                 | 실행         | 실행          |

이 가운데 두 줄은 잘못 짚기 쉬워요.

첫째는 conflict가 난 경우예요. cherry-pick이 conflict로 멈췄을 때 `git cherry-pick --continue`로 마무리하면 네 hook이 모두 실행돼요. 그러니 "cherry-pick이 pre-commit을 실행하나요?"라는 질문의 답은 conflict가 있었는지에 달려 있어요. commit 세 개를 한꺼번에 옮기다가 가운데 commit에서만 conflict가 났을 때는 `pre-commit`도 그 commit에서만 실행됐어요. rebase에는 이런 예외가 없어요. conflict를 해결하고 `git rebase --continue`를 해도 `pre-commit`은 실행되지 않았어요.

둘째는 amend예요. 옮긴 commit을 amend하면 hook을 쉽게 돌릴 수 있을 것 같고, 실제로 hook이 실행되기는 해요. 하지만 변경 내용은 이미 `HEAD`에 들어가 있어서 stage에는 아무것도 없어요. [lint-staged](https://github.com/lint-staged/lint-staged)처럼 stage된 file만 보는 hook은 검사할 대상이 없으니 그대로 통과해요. 전체 tree를 검사하는 hook이라야 의미가 있어요.

rebase 결과는 기본값인 merge backend 기준이에요. `git am`과 `git rebase --apply`는 `applypatch-msg`, `pre-applypatch`, `post-applypatch`라는 다른 hook을 써요. [githooks 문서](https://git-scm.com/docs/githooks)는 "The default pre-applypatch hook, when enabled, runs the pre-commit hook, if the latter is enabled."라고 설명해요.

## cherry-pick을 명령 두 개로 나눠요

cherry-pick에는 변경 내용을 stage에 올리는 일만 맡기고, commit은 `git commit`으로 만들면 돼요.

```sh
git cherry-pick --no-commit <sha>
git commit -C <sha>
```

[`--no-commit`](https://git-scm.com/docs/git-cherry-pick)은 변경 내용을 working tree와 index(staging area)에 적용하고 거기서 멈춰요. [`-C <sha>`](https://git-scm.com/docs/git-commit)는 원래 commit의 메시지와 작성자, 작성 날짜를 그대로 가져와요. commit한 날짜(committer date)는 새로 찍혀요.

앞의 예제에서는 두 번째 명령이 `pre-commit: secret found, commit refused`를 출력하고 종료 코드 1로 멈춰요. 검사를 통과하는 commit이라면 log에 네 hook이 모두 남아요. `pre-commit`도 평소 commit할 때처럼 바뀐 file을 stage된 상태로 봐요.

시작하기 전에 stage를 비워 두세요. 옵션 없는 `git cherry-pick`은 index에 다른 변경이 있으면 실행을 거부해요. `--no-commit`을 붙이면 그대로 실행되고, 이어지는 `git commit`이 그 변경까지 함께 commit해요.

새 worktree로 옮긴다면 거기에 hook이 있는지부터 확인하세요. JavaScript 프로젝트에 Git hook을 설치해 주는 [Husky](https://typicode.github.io/husky/)를 쓰는 저장소가 한 예예요. 9 버전은 Git이 `.husky/_`를 바라보게 하는데, 이 폴더는 자동으로 만들어지고 Git이 추적하지 않아요. 그래서 새 worktree에는 의존성을 설치하기 전까지 이 폴더가 없어요. 그동안 Git은 hook 없이, 경고도 없이 commit해요. hook이 있는지는 이렇게 확인해요.

```sh
test -x .husky/_/pre-commit && echo "hooks installed"
```

## 여러 commit이라면 rebase에 검사를 맡겨요

명령 두 개짜리 방법은 commit을 하나씩만 처리해요. 저라면 branch 전체를 옮길 때는 rebase가 commit을 하나 얹을 때마다 검사 명령도 돌리게 하겠어요.

```sh
git rebase --exec 'npm run lint' main
```

`npm run lint` 자리에는 hook이 실행하는 명령을 넣으면 돼요. 검사가 실패하면 어떻게 되는지는 [rebase 문서](https://git-scm.com/docs/git-rebase)에 분명히 나와 있어요. "Any command that fails will interrupt the rebase, with exit code 1." rebase는 검사에 실패한 commit에서 멈춰요. 거기서 file을 고치고 `git add`와 `git commit --amend`를 실행한 다음 `git rebase --continue`로 이어 가면 돼요.

주의할 점이 두 가지 있어요. 기본 설정에서는 commit을 고쳐도 Git이 실패했던 명령을 다시 돌려 주지 않아요. 다시 돌리고 싶다면 첫 명령에 `--reschedule-failed-exec`을 붙이세요. 그리고 검사 명령은 이미 commit된 file을 봐야 해요. 이 시점에는 stage에 아무것도 없거든요. stage된 file만 보는 linter는 앞의 amend처럼 모든 commit을 통과시켜요.

## conflict가 없을 때 hook을 건너뛰는 이유

문서에서는 답을 절반만 찾을 수 있어요. githooks 문서는 `pre-commit`을 두고 "is invoked by git-commit[1], and can be bypassed with the `--no-verify` option."이라고 설명해요. cherry-pick 이야기는 없어요. cherry-pick 문서에도 hook 설명은 전혀 없고요.

나머지 절반은 [`sequencer.c`](https://github.com/git/git/blob/v2.98.0/sequencer.c)에 있어요. cherry-pick, revert, rebase를 할 때 commit을 다시 적용하는 file이에요. conflict가 없으면 Git은 `git commit`을 따로 띄우지 않고 먼저 자기 process 안에서 commit을 만들어 봐요. 이 코드는 `prepare-commit-msg`와 `post-commit`을 직접 실행하지만 `pre-commit`과 `commit-msg`는 부르지 않아요. 위의 표와 맞아떨어져요.

`-e`를 붙였거나 그 방법으로 끝낼 수 없으면 Git은 `git commit`을 띄워요. 이때 `--no-verify`의 짧은 표기인 `-n`을 함께 넘겨요.

```c
if (!(flags & VERIFY_MSG))
        strvec_push(&cmd.args, "-n");
```

이 조건에 나오는 flag를 cherry-pick은 한 번도 켜지 않아요. 켜는 쪽은 commit 메시지를 고쳐 쓰는(reword) interactive rebase예요.

conflict가 난 cherry-pick은 처리 방식이 달라요. `git cherry-pick --continue`는 `-n` 없이 `git commit`을 실행해요. 그래서 직접 commit할 때와 똑같이 hook이 돌아요.

그러니까 `git commit`은 `-n`을 받지 않는 한 `pre-commit`을 실행해요. conflict가 없는 cherry-pick은 `git commit`을 아예 띄우지 않거나 `-n`을 붙여서 띄워요. `-n` 없이 띄우는 건 conflict를 해결하고 이어 갈 때뿐이에요.

## 언제 신경 써야 할까요

저는 commit을 새 branch로 옮기면서 hook도 꼭 통과시켜야 할 때 명령 두 개짜리 방법을 써요. 다른 checkout의 commit을 다시 올릴 때, 또는 hook이 생기기 전에 만들었거나 `--no-verify`로 만든 commit을 옮길 때예요.

commit 시점에 도는 hook이 없는 저장소라면 그냥 `git cherry-pick`으로 충분해요. 옮긴 결과에 CI가 같은 검사를 돌리는 경우도 마찬가지예요. 목표로 삼아야 할 건 이쪽이에요. 로컬 hook은 결과를 빨리 알려 주지만 옵션 하나면 누구나 건너뛸 수 있어요. 게다가 표에서 봤듯 특별한 옵션을 붙이지 않아도 hook을 건너뛰는 Git 명령이 있어요. 반드시 통과해야 하는 검사라면 CI에도 두세요.

하나만 기억한다면 이거예요. **`pre-commit`이 지키는 건 `git commit`이지 branch가 아니에요.** commit이 branch에 들어오는 길은 그 밖에도 있어요.

## 참고 자료

- [githooks](https://git-scm.com/docs/githooks): `pre-commit`과 applypatch 계열 hook을 실행하는 명령
- [git-cherry-pick](https://git-scm.com/docs/git-cherry-pick): `--no-commit`
- [git-commit](https://git-scm.com/docs/git-commit): `-C`와 `--no-verify`
- [git-rebase](https://git-scm.com/docs/git-rebase): `--exec`, `--reschedule-failed-exec`, merge backend와 apply backend
- [Git v2.98.0, `sequencer.c`](https://github.com/git/git/blob/v2.98.0/sequencer.c): `-n`을 붙이는 코드
