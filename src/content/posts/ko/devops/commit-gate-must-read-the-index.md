---
title: 'commit gate는 working tree가 아니라 index를 읽어야 해요'
description: 'disk에서 file을 읽는 pre-commit hook은 commit이 아니라 working tree를 검사해요. git checkout-index로 stage된 file을 임시 폴더에 꺼내 검사하는 방법과 주의할 함정을 정리해요.'
date: 2026-08-20T00:00:00.000Z
updated: '2027-01-02'
tags:
  - devops
  - git
  - git-hooks
  - ci
category: devops
draft: false
lang: ko
source_lang: en
source_slug: commit-gate-must-read-the-index
source_updated: '2027-01-02'
translation_date: '2027-01-02'
---

생성 file이 원본과 한 바이트도 다르지 않게 지키는 `pre-commit` hook을 만들었어요. 첫 버전은 Git에 stage된 file 목록을 물어본 뒤 `fs.readFileSync`로 disk에서 그 file을 그대로 읽었어요. 그렇게 읽으면 disk 위의 working tree를 보게 돼요. commit에 실제로 기록되는 건 index(Git의 staging area)인데도요.

두 영역은 일부만 stage된 file이 없을 때만 일치해요. 정작 commit gate가 제 역할을 해야 하는 순간은 바로 부분 stage가 일어났을 때예요. 두 file이 서로 맞는지 확인하는 hook이라면 어디서든 같은 문제가 생겨요. manifest와 lockfile, schema와 생성 client, fixture와 snapshot, 원본과 format 결과물을 대조하는 경우가 다 그래요.

`git checkout-index`로 stage된 항목을 임시 폴더에 꺼내두면 working tree나 stash를 전혀 건드리지 않고 핵심 문제를 해결해요. 막상 제대로 구현해 보니 예외 상황이 여럿 드러났어요. Git이 stage된 경로를 나열하는 방식, linter가 `--staged` 옵션을 구현한 방식, 검증 script가 `HEAD`와 비교하는 방식마다 함정이 있었거든요.

## disk에서 읽으면 두 방향으로 실패해요

working tree를 검사하는 방식은 꼼수나 악의가 없어도 쉽게 뚫려요. `generated/config.md`를 `source/config.md`와 맞춰 두는 저장소가 있다고 해볼게요. 작성자가 disk에서 두 file을 모두 고친 뒤 생성 file만 stage하는 상황이에요.

```bash
# 양쪽 모두 같은 새 내용으로 수정
printf 'v2\n' > source/config.md
printf 'v2\n' > generated/config.md
git add generated/config.md       # 생성 file만 stage
git commit -m "update config"     # gate 통과, 이제 HEAD는 생성 file만 앞선 상태
```

disk에서는 두 file 내용이 같으니 `fs.readFileSync`를 쓰는 hook은 어긋난 게 없다고 보고 종료 코드 0으로 끝나요. `HEAD`에는 새 생성 file만 들어가고 원본은 옛 버전 그대로 남죠. 막으려고 만든 바로 그 결함을 hook이 그대로 통과시켰어요.

반대 방향 실패는 평소 작업하다 보면 자주 부딪혀요. 서로 짝이 맞는 변경을 제대로 stage해 두고 관련 없는 작업 중 수정은 `source/config.md`에 stage하지 않은 채 남겨 둔 상태로 commit하는 경우예요. disk에서 읽는 hook은 stage하지 않은 수정까지 함께 보고 정상 commit을 막아버려요.

더 곤란한 상황도 있어요. hook이 생성 file을 다시 만들라고 안내해서 생성기를 돌리면 stage하지 않은 수정까지 생성 결과물에 그대로 딸려 들어가요. 이런 잘못된 차단이 반복되면 사람들은 결국 `--no-verify`를 붙이거나 hook 자체를 꺼버려요.

## stage된 내용을 읽는 네 가지 방법

commit gate가 stage된 file을 검사하는 방법은 네 가지예요. working tree를 안전하게 지키는 쪽과 기존 검사 코드를 그대로 쓰는 쪽 사이에서 선택이 갈려요.

| 방식 | index 읽기 | working tree나 stash 변경 | 폴더 단위 검사 재사용 |
| --- | --- | --- | --- |
| disk에서 file 읽기(`fs.readFileSync`) | 아니요 | 아니요 | 예 |
| 실행 전 stage하지 않은 변경을 stash하기 | 예 | 예(checkout과 `refs/stash` 변경) | 예 |
| `git show :<path>`로 blob stream 읽기 | 예 | 아니요 | 아니요(process당 file 하나씩 stream) |
| `git checkout-index --prefix`로 꺼내 두기 | 예 | 아니요 | 예 |

stage하지 않은 변경을 잠시 stash해 두는 방법도 동작은 해요. [pre-commit](https://pre-commit.com/) framework도 stage된 file을 "by temporarily stashing the unstaged changes" 방식으로 검사해요. 하지만 commit 도중에 checkout과 stash 목록을 바꾸기 때문에 명령이 중간에 실패하거나 다른 process가 tree를 건드리면 위험해요.

secret scanner처럼 file 하나만 따로 떼어 검사하는 hook이라면 `git show :<path>`로 blob을 stream해 읽는 쪽이 깔끔해요. 저장소에 disk 위 폴더를 비교하는 검사 script나 CI 작업이 이미 있다면 이야기가 달라요. stream 방식을 택하는 순간 폴더 비교 코드를 따로 하나 더 만들어 유지해야 하거든요.

## index 내용을 임시 폴더로 꺼내 검사해요

가장 잘 맞았던 방법은 [`git checkout-index`](https://git-scm.com/docs/git-checkout-index)로 관련 index 항목을 임시 폴더에 꺼내둔 뒤 저장소에 이미 있는 비교기를 그 임시 tree 안에서 돌리는 거였어요.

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
  // tmp 안에서 저장소의 기존 폴더 비교기 실행
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
```

`git ls-files -z -- ...dirs`는 그 폴더에서 지금 index에 올라가 있는 경로를 NUL 바이트(`\0`)로 구분해 출력해요. 삭제하도록 stage된 file은 빠지고 새로 추가해 stage된 file은 포함돼요.

`git checkout-index --prefix=${tmp}/ -z --stdin`은 working tree나 `refs/stash`를 건드리지 않고 stage된 blob을 임시 폴더에 써넣어요. index에 담긴 file 권한 bit도 함께 복원해 주기 때문에 실행 권한을 확인하는 검사도 `tmp` 안에서 그대로 돌아가요. 임시 경로에 `fs.realpathSync`를 호출해 두면 macOS의 `/var`와 `/private/var` 같은 OS symlink를 미리 풀어줘서 경로 비교가 어긋나지 않아요.

올바른 영역을 읽는 건 절반뿐이에요. 주변 정책 두 가지도 똑같이 챙겨야 했어요. 먼저 검사 범위를 이번 commit에 stage된 file 묶음으로 한정해야 저장소 다른 곳이 어긋났다고 관련 없는 변경까지 막지 않아요. 또 hook이 작성자 대신 file을 다시 생성해서도 안 돼요. 누군가 생성 file을 손으로 고쳤는데 말없이 덮어쓰면 그 작업을 날려버려요. 재생성 명령만 출력하고 실행은 사람이 직접 하게 둬야 해요.

## stage된 경로 목록을 빠뜨리지 않고 읽어요

알맞은 폴더를 꺼내두려면 먼저 hook이 stage된 경로 목록을 정확히 읽어야 해요. `git diff --cached --name-only`에는 목록에서 경로를 조용히 누락시키는 기본 설정이 두 가지 있어요.

| 기본 설정 | 동작 | 해결 방법 |
| --- | --- | --- |
| 이름 변경 감지 켜짐(`diff.renames` 기본값 `true`) | 바뀐 뒤의 도착 경로만 출력 | `--no-renames` |
| `core.quotePath` 켜짐 | 비ASCII 경로를 C 스타일로 따옴표 처리(`"caf\303\251.md"`) | `-z` |

[`--no-renames`](https://git-scm.com/docs/git-diff#Documentation/git-diff.txt---no-renames)를 빼먹으면 감시 대상 폴더 밖으로 옮긴 file은 바깥쪽 도착 경로만 출력돼요. 정작 감시 대상 폴더는 표시되지 않아서 이번 commit이 망가뜨린 바로 그 tree를 gate가 건너뛰어요.

`-z`를 쓰지 않으면 [`core.quotePath`](https://git-scm.com/docs/git-config#Documentation/git-config.txt-corequotePath)가 비ASCII 바이트가 들어간 경로를 큰따옴표와 8진수 escape로 감싸버려요. `file.startsWith("source/")` 같은 접두사 검사는 맨 앞의 `"`만 보고 hook이 검사하기도 전에 그 경로를 지나쳐요. 두 버그 모두 hook 코드를 눈으로 읽을 때는 못 봤고 이름을 바꾼 file과 비ASCII 이름의 file을 test에 심어 넣고 나서야 드러났어요.

### 기존 gate를 `-z`로 옮길 때의 함정

새로 만드는 hook이라면 `-z`가 정답이에요. *기존* hook을 줄바꿈 구분 출력에서 `-z` 단독 방식으로 옮겼을 때는 미묘한 회귀가 생겼어요.

Git이 모든 비ASCII 바이트를 따옴표로 감쌀 거라고 짐작한 게 실수였어요. 그렇게 생각하니 `-z`가 무조건 더 엄격해 보였거든요. `core.quotePath`가 `false`면 Git은 UTF-8 경로를 그대로 출력하고 JavaScript의 `String.prototype.trim()`은 일반 끝 공백뿐 아니라 `U+00A0`(줄바꿈 방지 공백)까지 잘라내요. 그래서 출력 줄을 trim하던 예전 hook은 끝 공백이 붙은 file 이름 두 가지를 잡아냈지만 정확한 `-z` parser는 둘 다 그냥 통과시켰어요.

| stage된 file 이름 | 출력 줄(`core.quotePath = false`) | 기존(출력 줄 trim) | `-z` 원문 비교 |
| --- | --- | --- | --- |
| `app.js` + `U+00A0` | 그대로 출력 | 일치(JS `trim()`) | 불일치 |
| `app.js` + 공백 | 그대로 출력(따옴표 없음) | 일치 | 불일치 |
| `app.js` + tab | 따옴표 처리(항상) | 불일치 | 불일치 |
| `café.js` | 그대로 출력(`true`일 때 따옴표) | 일치(`true`: 놓침) | 일치 |

기존 hook과 새 hook을 나란히 돌려 보고서야 이 빈틈을 찾았어요. `core.quotePath`의 두 설정 아래에서 모든 file 이름과 음성 대조 사례 세 가지(`README.md`, `"`가 섞인 유사 이름, `.jsx` 유사 이름)를 함께 test했더니 `-z`가 놓친 이름 두 개가 드러났거든요. 기존 gate를 옮기는 동안 검사가 느슨해지지 않게 하려면 기존 판별 방식과 `-z` 판별 방식을 함께 두고 둘 중 하나라도 걸리면 거부하면 돼요.

## `git diff`가 working tree 수정을 숨기는 경우

어떤 hook은 disk에서만 읽을 수 있는 하위 tool에 의존하기 때문에 먼저 `git diff`를 돌려 일부만 stage된 file을 막아두곤 해요. 이 방어에는 빈틈이 있어요. `git diff`는 index의 metadata를 믿거든요.

`git update-index`로 [`--skip-worktree`](https://git-scm.com/docs/git-update-index)나 `--assume-unchanged`가 켜져 있거나 cache된 stat 항목이 여전히 일치하면 working tree 수정은 `git diff`에서 아예 사라져요. 뒤이어 disk를 읽는 검사가 정작 commit에는 없는 바이트를 검사하게 돼요.

이 빈틈을 막으려면 working tree file을 직접 hash해야 해요. 이렇게 얻은 object ID를 index에 담긴 stage된 blob ID와 비교하면 실제 내용이 같은지 바로 확인돼요.

```sh
ls_out=$(git ls-files -s -- "$path") || exit 1
index_oid=$(printf '%s\n' "$ls_out" | awk 'NR == 1 && $3 == 0 { print $2 }')
now=$(git hash-object --no-filters -- "$path") || exit 1
if [ -z "$index_oid" ] || [ "$now" != "$index_oid" ]; then
  printf '%s: working-tree bytes differ from the staged blob\n' "$path" >&2
  exit 1
fi
```

`git ls-files -s`는 두 번째 열에 stage된 blob의 object ID를 출력해요(conflict 없는 정상 항목이면 세 번째 열의 stage 번호가 `0`이에요). `git hash-object --no-filters`는 disk 위 원본 바이트를 그대로 hash하고요. `--skip-worktree`가 붙은 file로 확인해 보니 diff에 기댄 검사는 stage하지 않은 바이트에 working tree 검사를 그대로 돌려버렸어요. hash 비교 쪽은 commit을 거부하고 그 경로를 정확히 짚어냈어요.

## tool의 `--staged` 옵션은 직접 확인하기 전에 믿지 마세요

tool에 내장된 `--staged` 옵션이 working tree를 읽는 실수를 그대로 저지르기도 해요. Bun 1.4.4의 `bun lint --staged`는 Git에서 stage된 file 이름만 받아온 뒤 disk 위 working tree 바이트를 lint했어요. 연습용 저장소에서 양쪽 실패가 모두 재현됐어요.

| stage된 바이트 | working tree 바이트 | Bun 1.4.4 `bun lint --staged` |
| --- | --- | --- |
| `{x:1, x:2}`(버그) | `{x:1}`(정상) | 종료 코드 0(잘못된 통과) |
| `{x:1}`(정상) | `{x:1, x:2}`(버그) | 종료 코드 1(잘못된 차단) |

그 버전에서 `bun fmt --staged`가 그나마 안전했던 건 일부만 stage된 file을 만나면 종료 코드 2로 거부했기 때문이에요.

Bun은 1.5.0에서 이 동작을 고쳤어요. 이 버전으로 다시 test해 보니 양쪽 모두 기대한 대로 나왔어요. stage 쪽에 버그가 있고 working tree가 깨끗하면 종료 코드 1로 끝나요. stage 쪽이 깨끗하고 working tree에만 버그가 있으면 종료 코드 0으로 통과하고요. 지금 [Bun linter 문서](https://bun.com/docs/lint)에도 "Bun lints the staged version, which is what the commit gets."라고 분명히 적혀 있어요.

Bun이 고쳐졌어도 다른 linter나 scanner에 대한 교훈은 그대로 남아요. 일부만 stage된 file로 직접 확인하기 전까지는 `--staged`를 그저 대상 경로를 고르는 옵션 정도로만 보세요. tool이 working tree를 읽는다면 `git checkout-index`로 stage된 file과 lint 설정을 임시 폴더에 꺼내둔 뒤 그 안에서 lint를 돌리면 돼요.

이런 읽기 전용 lint 단계를 `lint-staged`와 함께 쓸 때는 `lint-staged` 작업으로 넣지 말고 그보다 먼저 도는 별도 hook 단계로 분리하세요. `lint-staged` 작업이 실패하면 working tree에 백업 stash 복원이 걸리거든요. 얻는 건 아무것도 없는데 읽기 전용 검사가 hard reset과 stash 복원 위험만 떠안게 돼요.

## 검증 diff와 `HEAD` 기준선에서도 같은 경계가 나타나요

같은 경계 문제는 `pre-commit` hook 밖에서도 그대로 드러나요. 검증 script나 `HEAD`를 읽는 tool에서도 같은 상황이 생기거든요.

### 재생성한 file이 바뀌지 않았는지 검증할 때

검증 script가 추적 중인 결과물을 다시 만든 뒤 이미 commit된 내용과 달라진 게 없는지 확인한다고 해볼게요.

```bash
# stage된 변경을 못 봄: `git add` 직후에는 working tree와 index가 일치
git diff --quiet -- reports/

# commit과 비교하고 정확한 경로를 지정
git diff --quiet HEAD -- reports/sample-key.jsonl reports/sample-meta.json
```

`reports/sample-key.jsonl` 끝에 1바이트를 붙이고 stage한 상태에서 돌려보니 첫 번째 명령은 종료 코드 0으로 끝났고 두 번째 명령은 1로 끝났어요. `HEAD`를 빼면 `git diff`는 working tree와 index를 비교하는데 `git add` 직후에는 둘이 완전히 같거든요.

폴더 대신 정확한 경로를 적는 것도 중요해요. 폴더 단위로 경로를 지정하면 나중에 같은 폴더에 새로 들어온 관련 없는 file까지 딸려 와요. 새 결과물이 추가됐을 뿐인데도 원래 지키려던 file이 어긋난 것처럼 보이죠.

### working tree를 고치는데 tool은 `HEAD`를 읽을 때

비슷한 일이 Git 영역 한 칸 뒤에서도 벌어져요. 제가 돌려본 기준선 linter는 commit된 기준선 file을 확인한 뒤 어떤 모듈이 예전 예외 기준을 이제 통과한다며 이런 알림을 띄웠어요.

```text
audit-baseline.md: remove size-limit exception for module-a (now passing)
```

disk에서 `audit-baseline.md`를 고쳤는데도 알림은 사라지지 않았어요. lint를 다시 돌려도, 하위 file을 재생성해도, 전체를 처음부터 다시 돌려도 그대로였죠. linter 소스를 열어보니 이유가 바로 보였어요.

```js
function headFile(root, file) {
  return git(root, ["show", `HEAD:${file}`]);
}
```

이 메시지는 file을 고칠 때가 아니라 commit할 때 사라져요. `HEAD`를 읽는 설계 자체는 일리가 있어요. 공식 기준선은 commit된 file이고 아직 commit되지 않은 수정으로 경고를 덮어버리면 안 되니까요. 다만 안내 문구만 봐서는 working tree를 고치라는 말처럼 들린다는 게 함정이에요.

| Git 영역 | 이 영역을 읽는 명령 | 수정이 반영되는 시점 |
| --- | --- | --- |
| working tree | `fs.readFileSync`, 인자 없는 `git diff` | file 저장 시점 |
| index(staging area) | `git checkout-index`, `git show :<path>`, `git diff --cached` | `git add` 시점 |
| `HEAD` | `git show HEAD:<path>`, `git diff HEAD` | `git commit` 시점 |

고친 내용을 검사가 무시하는 것처럼 보이면 같은 명령을 다시 돌리기 전에 이 세 영역 중 어디를 읽고 있는지부터 확인해 보세요.

## 이 방식이 통하는 이유와 commit gate test 방법

`git checkout-index`로 stage된 경로를 꺼내 검사하는 방식이 잘 통하는 이유는 단순해요. `git commit`이 막 기록하려는 바로 그 tree를 hook이 그대로 들여다보기 때문이에요. 결함을 통과시키는 구멍도, 작업 중 수정 때문에 정상 commit을 막는 일도 함께 사라지고 working tree와 stash도 건드리지 않아요.

이 보장을 제대로 검증하려면 `git init`으로 만든 실제 저장소 fixture로 옮겨야 했어요. 처음 만든 test 묶음은 부분 stage 우회 버그가 살아 있는데도 9개 중 9개를 다 통과시켰거든요. 평범한 임시 폴더에는 Git index가 없기 때문이에요. index와 working tree가 갈라지는 상황은 실제 Git 저장소에서만 생겨요.

막아야 할 상황에서 확실히 실패하는지도 변이 test로 확인하기 시작했어요. hook의 안전장치를 일부러 하나씩 망가뜨린 뒤(`--no-renames` 제거, `-z` 제거, index 대신 disk에서 읽기, merge conflict를 stage하기) 각각에서 test가 실패하도록 요구하는 방식이에요.

실행 중에 생기는 예외 상황 두 가지도 hook 안에서 직접 챙겨야 했어요. merge conflict가 남아 있으면 `git ls-files`가 merge stage마다 한 줄씩 출력하고 `git checkout-index`는 `is unmerged` 오류로 실패해요. `git ls-files -u`로 그 상태를 먼저 감지해 conflict가 난 경로 이름을 바로 알려 주게 했어요. 또 모든 Git 하위 process(`git rev-parse`, `git diff --cached`, `git ls-files`, `git checkout-index`)를 같은 오류 처리기로 감싸두면 index가 손상됐을 때도 날것의 stack trace를 쏟아내는 대신 바로 조치할 수 있는 한 줄만 보여줘요.

## 실전 정리

hook이나 CI 단계에서 여러 file을 서로 비교해야 하고 기존 폴더 기반 비교기를 그대로 쓰고 싶다면 `git checkout-index --prefix` 방식이 잘 맞아요. `--staged` 옵션을 믿기 어려운 tool로 stage된 file 여러 개를 lint할 때도 유용해요. stage된 file을 lint 설정과 함께 임시 폴더에 꺼내두면 linter를 한 번만 실행해도 되고 무시 패턴도 그대로 적용되거든요.

file을 하나씩 따로 검사한다면 임시 폴더를 만들 필요가 없어요. secret scanner나 단일 file 검증기는 임시 tree 없이 `git show :<path>`로 바로 stream해서 읽으면 돼요. ESLint와 `bun lint`도 둘 다 `--stdin --stdin-filename <path>`를 받아요(Bun 1.5.0에서 `bun lint --help --all`로 확인했어요). 다만 stage된 file이 많아질수록 process마다 file 하나씩 pipe로 넘기는 방식은 점점 느려져요.

로컬 hook 자체에도 한계는 있어요. [`git cherry-pick`이 `pre-commit`을 건너뛰는 글](/ko/posts/cherry-pick-skips-pre-commit-hook)에서 적었듯 로컬 hook이 지키는 건 branch가 아니라 `git commit`이에요. conflict 없는 cherry-pick이나 rebase, `--no-verify`를 쓰면 commit이 그대로 들어와요. index를 읽도록 고치면 로컬 피드백이 정확해지고 사람들이 hook을 끄게 만드는 잘못된 차단도 줄어들어요. 최종 검사는 여전히 CI의 몫이고요.

하나만 기억한다면 이거예요. **commit에 담기는 건 working tree가 아니라 Git index예요.** index를 검사하지 않으면 gate는 엉뚱한 commit을 검증하게 돼요.

## 참고 자료

- [`git-checkout-index`](https://git-scm.com/docs/git-checkout-index): index 항목을 임시 폴더에 꺼내 두는 `--prefix`, `--stdin`, `-z` 옵션
- [`git-diff` (`--no-renames`)](https://git-scm.com/docs/git-diff#Documentation/git-diff.txt---no-renames): 이름 변경 감지 기본값과 `--name-only`가 도착 경로만 출력하는 이유
- [`git-config` (`core.quotePath`)](https://git-scm.com/docs/git-config#Documentation/git-config.txt-corequotePath): 비ASCII 경로의 기본 C 스타일 따옴표 처리와 제어 문자 escape
- [`git-update-index`](https://git-scm.com/docs/git-update-index): `git diff`에서 working tree 수정을 숨기는 `--skip-worktree`와 `--assume-unchanged` bit
- [Bun documentation: Linter](https://bun.com/docs/lint): 최신 Bun에서 `bun lint --staged`의 동작 방식
- [pre-commit documentation](https://pre-commit.com/): stage하지 않은 변경을 잠시 stash해서 stage된 변경을 격리하는 pre-commit framework 동작 방식
