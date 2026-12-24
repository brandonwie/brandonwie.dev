---
title: '수명이 있는 artifact: agent harness가 남길 페이지를 고르는 법'
description: 'agent는 쓸 만한 페이지를 몇 분이면 만들어요. 정작 비싼 건 몇 달 전에 만들어 놓고 아직도 최신처럼 보이는 페이지예요.'
date: 2026-12-18T00:00:00.000Z
updated: '2026-12-18'
tags:
  - b3
  - devops
  - architecture
category: devops
draft: false
lang: ko
source_lang: en
source_slug: artifacts-with-a-lifespan
source_updated: '2026-12-18'
translation_date: '2026-12-18'
---

B3에서 같은 종류의 페이지가 자꾸 눈에 띄었어요. 몇 달 전에 만들었는데 아직도 최신처럼 보이는 페이지요. B3는 제 개인 agent harness이자 knowledge 저장소예요. 지난 7개월 동안 여기에 생성된 HTML이 두 갈래로 쌓였어요. 하나는 `scripts/workflow-pages.js`가 만드는 한국어·영어 워크플로 페이지이고 다른 하나는 `projects/b3/architecture/model.json`으로 만든 인터랙티브 Cytoscape 아키텍처 viewer예요.

만든 날에는 페이지마다 분명 쓸모가 있었어요. 그런데 얼마나 오래 둘지, 아직 독자에게 도움이 되는지 누가 확인할지, 설명하던 워크플로가 은퇴하면 어떻게 할지는 어느 페이지에도 적혀 있지 않았어요.

이제 B3는 이걸 lifecycle 문제로 다뤄요.

아래에서는 2026-12-18 감사에서 찾은 것과 Anthropic에서 빌려 온 분류, 그 분류에 맞춰 만든 검사 도구, 그리고 아직 증명하지 못한 부분을 차례로 풀어 볼게요.

## build가 조용해도 생성된 화면은 원본과 어긋날 수 있어요

첫 번째 문제는 아키텍처 viewer였어요. build script(`projects/b3/architecture/frontend/build.js`)는 `model.json`을 `index.html`에 넣어 주기만 했어요. `--check` 모드도 없었고 페이지 옆에는 Git이 추적하지 않는 `model.json` 사본까지 남겼죠. 페이지와 원본을 비교하는 장치가 없으니 어긋남을 보여 주는 기록은 날짜별 snapshot뿐이었어요.

| Snapshot   | Node / edge | 시리즈 항목 | 비고                               |
| ---------- | ----------- | ----------- | ---------------------------------- |
| 2026-05-30 | 92 / 134    | 10          | 기준점                             |
| 2026-06-14 | 92 / 134    | 10          | 변화 없음                          |
| 2026-08-18 | 95 / 138    | 10          | 소폭 증가                          |
| 2026-12-03 | 67 / 102    | 10          | 수동으로 다시 build                |
| 2026-12-18 | 67 / 102    | 11          | `--check`로 다시 build, 이 글 기준 |

다시 build하면서 모델이 작아지는 것 자체는 있을 수 있는 일이에요. 문제는 그 build에 딸려 왔어요. 12월 3일 build에서 시리즈 slug 열 개의 이름이 바뀌었어요. 공개 페이지 `/system/b3`는 후속 수정으로 복구되기 전까지 기존 글을 전부 "planned"로 보여 줬고요.

12월 14일에는 모델을 고친 뒤 공개 snapshot이 낡은 채로 남았는데도 `snapshot:3b:check`는 여전히 0으로 끝났어요. 이 validator는 commit된 JSON의 schema와 privacy만 봤어요. `model.json` 기준으로 최신인지는 한 번도 따지지 않았어요.

## hash 검사가 통과해도 은퇴한 도구를 가리키는 글은 남아 있을 수 있어요

워크플로 페이지는 사정이 나아 보였어요. source pin이 이미 19개 있었고(skill 버전과 file의 SHA-256 hash를 고정하는 `describes:` 항목 `6 + 10 + 3`개) pin은 전부 일치했어요. 이 검사인 `workflow-pages.js --check`는 B3의 로컬 pre-commit hook과 pre-push hook에서 돌아요. CI job에서는 돌지 않으니 hook이 설치된 머신에서 만든 commit만 지켜 줘요.

같은 감사에서 독자가 보면 헷갈릴 낡은 내용이 세 종류나 나왔어요.

- `projects/b3/architecture/README.md`는 여전히 pane-runner 워크플로 페이지(`herdr-task-session/`)로 독자를 보내고 있었어요. 그 runner는 나흘 전에 이미 은퇴했어요. 페이지가 디스크에 남아 있어서 link도 멀쩡히 열렸어요.
- `subsystems.md`는 독립 cleanup skill이 은퇴했다고 적고 있었어요. 다시 쓰이기 시작한 지 열흘이나 지난 skill이었는데요.
- wrap 관련 참조 두 곳은 존재하지 않는 snapshot task를 가리켰어요. `snapshot:3b:check`가 아니라 `snapshot:b3:check`로 적혀 있었거든요.

README 문제는 v1의 어떤 구조 검사로도 잡지 못했을 거예요. 구조적으로 깨진 곳이 없었으니까요. link는 실제로 있는 file을 가리켰고, 틀린 건 지금 어떤 runner를 쓰는지에 대한 설명이었죠.

이런 낡은 설명은 사람이 정해진 날짜에 가이드를 다시 읽거나, 거기서 시작한 session이 어디에 도착했는지 기록해 둘 때만 잡혀요.

## 먼저 물어야 할 건 페이지가 얼마나 오래 쓸모 있느냐예요

Anthropic에는 Claude Code 팀이 Artifacts를 어떻게 쓰는지 소개한 글이 있어요. 이 글은 질문 하나로 페이지를 두 갈래로 나눠요. _"이 artifact는 얼마나 오래 쓸모가 있을까?"_

Ephemeral artifact는 검토용 요약이나 출시 일정표처럼 딱 한 번 필요한 순간에 쓰이고 누군가 그걸 보고 움직이면 끝나요. Living artifact는 계속 다시 찾는 페이지라서 유지 비용이 따라붙어요. 글에서는 담당 owner를 정하거나 정기 routine이 새로 고치게 하라고 해요. 같은 글에는 "midput"이라는 말도 나와요. input과 정식 output 사이에 걸친 미완성 작업을 가리키는데 prototype이 좋은 예예요.

제가 가장 쓸모 있다고 느낀 습관은 ephemeral 경로의 맨 끝에 있었어요. _"ephemeral artifact를 떠나보내기 전에 그 prompt나 layout이 남겨 둘 만한지 확인하세요."_

B3는 agent runtime 여덟 개를 쓰는데 Claude Code 문서는 hosted artifact를 이렇게 설명해요. _"backend 없는 독립 페이지 하나"_

hosted 페이지에서 사실을 고치기 시작하면 나머지 runtime 일곱 개는 빠지게 돼요. Git 밖에 고칠 수 있는 사본도 하나 더 생기고요. B3의 단일 수정 지점 규칙(ADR-139)이 금지하는 구조예요.

B3에 맞춰 바꾼 내용은 규칙 하나로 줄어들었어요. B3는 기록의 원본인 Git file을 L0라고 부르고 거기서 파생된 모든 것을 L1이라고 불러요. artifact는 언제나 L1이에요. 생성된 HTML은 Markdown, JSON, TLA+ 원본에서 나와요. 검사는 로컬에서 받고 독자가 사라지면 은퇴하죠.

## 수명 분류 다섯 가지가 페이지의 자리와 끝을 정해요

ADR-141은 이 질문을 다섯 가지 분류로 풀어요.

| 분류                         | 목적                                  | 저장 위치                                            | 유지 관리                                | 끝나는 시점                         |
| ---------------------------- | ------------------------------------- | ---------------------------------------------------- | ---------------------------------------- | ----------------------------------- |
| Ephemeral (`E`)              | 한순간용, 검토용 요약이나 가설        | Gitignore된 `tmp/artifacts/` 또는 inline preview     | 없음                                     | 누군가 보고 움직임, cleanup 때 삭제 |
| Midput (`M`)                 | 선택지와 계획 사이의 인터랙티브 단계  | "Copy as prompt" export가 있는 일회용 단일 file HTML | 결정을 `plan.md`나 ADR로 harvest         | 결정을 harvest하면 HTML 삭제        |
| Living-Local (`LL`)          | 저장소 상태를 따라가는 상시 참고 자료 | commit된 결정적 HTML 또는 필요할 때 여는 dashboard   | `artifact:` 카드, 검사, `review_by` 날짜 | `end_condition` 발동                |
| Living-Hosted (`LH`, 예약됨) | living-local 페이지의 hosted 사본     | 로컬 페이지에서 렌더링한 hosted URL                  | 출처 tag, 기준은 계속 로컬               | v2 전까지 정의하지 않음             |
| Blueprint (`B`)              | 다시 쓸 수 있는 prompt나 layout       | `resources/templates/artifacts/`                     | 30일 재사용 기대치                       | 재사용 기대치가 반증됨              |

blueprint는 서로 다른 session 날짜에 두 번 이상 쓰이고 사람이 승인해야만 승격돼요. backend나 보는 사람의 로그인, 여러 route, 영구 저장이 필요하거나 23 MiB를 넘는 건 아예 artifact가 아니에요. 그런 건 별도 저장소로 보내요.

위치는 저장소 종류에 따라 달라요. 제 개인 저장소라면 living 페이지를 B3 안의 `projects/<repo>/artifacts/`에 둬요. 공개 대상 package root 밖이에요. 팀이 같이 쓰는 저장소에는 추적되는 변경을 하나도 만들지 않아요. ephemeral HTML은 무시 처리된 `.local/artifacts/` 아래에 두고 living 화면은 비공개 B3 tree에 남겨요.

강제하는 데에는 한계가 있어요. 저장소 안의 library는 hosted 공개에서는 권고 역할만 해요. 물어보면 경로를 거부할 수는 있지만 agent가 publish 도구를 직접 부르면 막지 못해요. 팀 공용 저장소에서 실제로 잠그는 건 launcher 환경 설정(`CLAUDE_CODE_DISABLE_ARTIFACT=1`, `CLAUDE_CODE_ARTIFACT_PUBLISH_EDITS=0`)이나 추적되지 않는 로컬 설정(`"enableArtifact": false`)이에요.

## 중앙 registry 대신 페이지마다 자기 카드를 들고 있어요

가장 뻔한 설계는 중앙 `artifacts.json`이었어요. 하지만 B3의 은퇴 장부를 보면 그러면 안 될 이유가 있었어요.

고정된 tier 감쇠 모델은 보고만 하는 점검을 770번 돌리고도 tier를 하나도 바꾸지 못했어요. 손으로 관리하던 rule 목록은 rule 다섯 개를 빠뜨렸어요. 중앙 skill registry는 filesystem에 이미 있던 기록 56개를 중복으로 들고 있었고요. 중앙 목록을 또 만들면 같은 패턴이 되풀이될 테고 동시에 도는 worktree끼리 그 목록을 두고 부딪힐 거예요.

대신 living 페이지는 바로 옆 `README.md`의 frontmatter에 자기 카드를 직접 적어요. 아래는 아키텍처 viewer에 실제로 붙어 있는 카드예요.

```yaml
artifact:
  id: b3-architecture-frontend
  owner: brandon
  reader:
    "B3 operator exploring layer boundaries, subsystem ownership, and flows
    before architecture edits"
  outputs:
    - index.html
  verify:
    generator: architecture-frontend
    review_by: "2027-03-18"
  end_condition:
    kind: standing
```

`verify.generator`는 `scripts/artifact-check.js` 안에 고정된 allowlist의 항목 하나를 가리켜요. 덕분에 YAML에 shell 명령이 들어갈 일이 없어요. 모르는 key가 있거나 형식이 깨진 카드는 실패해요. 지금의 pane-runner 페이지처럼 `status: deprecated`가 붙은 페이지는 living 카드를 받지 못해요.

privacy는 기본 거부(default-deny)예요. 실제로 꼭 필요했던 설정이에요. 기존 pin 경로 19개 중 5개는 privacy matrix에 행이 아예 없었거든요.

CLI는 오프라인에서 돌아요. 아래는 2026-12-18에 나온 출력이에요.

```text
$ bun scripts/artifact-check.js check
artifact-check: 3 living card(s) ok

$ bun scripts/artifact-check.js due --today 2026-12-18
artifact-due: 0 due across 3 living card(s) (2026-12-18)

$ bun scripts/artifact-check.js health --today 2026-12-18 --out tmp/artifacts/b3-health.html
artifact-health: wrote tmp/artifacts/b3-health.html (10029 bytes)
```

`check`는 등록된 generator를 `--check` 모드로 돌리고 모든 pin을 검증해요. viewer에 새로 생긴 `build.js --check`도 여기에 들어가요. `due`는 기한이 지난 `review_by` 날짜와 이미 발동한 종료 조건을 짚어 줘요. `health`는 10,029바이트짜리 dashboard를 만들어요.

이 dashboard는 모델을 부르지도 않고 네트워크 요청도 보내지 않아요. 권한은 owner 전용이고 Content-Security-Policy는 hash가 붙은 자체 inline style과 script만 허용해요.

v1에서 이 CLI는 권고용이에요. B3는 wrap과 triage 때 이걸 돌리지만 commit을 막는 데는 쓰지 않아요.

## harness를 고치던 고리가 이제 페이지도 거두고 솎아 내요

[스스로 고치고, 그 고침마저 정리하는 harness](/ko/posts/a-harness-that-fixes-itself)에서 agent friction을 다루는 B3의 고리를 설명했어요. friction을 붙잡고 고침을 제안하고 사람이 승인하게 한 다음, 비용만큼 값을 못 하는 건 가지치기하는 고리예요. 지금은 은퇴한 로컬 friction log 대신 GitHub issue 위에서 돌지만 모양은 그대로예요. ADR-141은 같은 고리를 생성된 페이지까지 넓혀요.

```mermaid
flowchart LR
  A["Ephemeral 또는 Midput 페이지"] --> B{"남길 가치가 있나?"}
  B -- "아니요" --> X["cleanup 때 삭제"]
  B -- "예" --> H["wrap 때 harvest 한 줄"]
  H --> G{"서로 다른 session 날짜 두 번 이상?"}
  G -- "아직" --> W["harvest 장부에서 대기"]
  G -- "예, 사람이 승인" --> L["Living-Local 페이지 또는 Blueprint"]
  L --> V["pin, generator 검사, review_by, outcome_check"]
  V --> E{"30일 기대치"}
  E -- "확인됨" --> K["유지"]
  E -- "반증됨" --> R["commit 하나로 수정 또는 은퇴"]
```

이 다이어그램 안에는 고리가 네 개 들어 있어요.

1. 먼저 harvest예요. 쓸모 있던 midput을 wrap에서 지우기 전에 session은 `.agents/artifacts/harvest.jsonl`에 한 줄을 남겨요. 이 file은 비공개이고 덧붙이기만 할 수 있어요. 어떤 패턴이 후보가 되려면 서로 다른 session 날짜에 두 번 이상 쓰여야 해요. 승격은 그다음에도 사람이 승인해야 해요.
2. 검증은 두 종류예요. pin과 generator 검사는 바이트와 hash가 맞는지 증명해요. `outcome_check` 이벤트는 living 가이드에서 시작한 실제 session이 한 번도 바로잡히지 않고 지금 쓰는 올바른 절차에 도착했는지 기록해요. README 문제를 잡을 수 있었던 건 두 번째뿐이에요.
3. 페이지가 다시 harness로 돌아와요. `decision-midput.md` blueprint와 health dashboard는 둘 다 prompt를 내보내요. 페이지에서 내린 결정은 텍스트 형태로 Git session에 돌아가요.
4. 네 번째는 kill switch예요. 다음 섹션에서 다룰 30일 시험 운영이죠.

## 설계는 30일 시험 운영 중이고 판정은 아직이에요

2026-12-18에 B3의 기대치 장부에 반증 가능한 기대치 두 개를 넣었어요. 기한은 둘 다 2027-01-17이에요.

- `141-architecture-guide-reader-outcome`은 아키텍처 가이드에서 시작한 session이 한 번도 바로잡히지 않고 올바른 절차에 도착하는지 봐요. 배포 이후 서로 다른 session 날짜에 두 번 이상 그래야 통과해요.
- `141-artifacts-v1-cross-session-reuse`는 `decision-midput`이나 health dashboard를 friction 없이 다시 쓰는지 봐요. 기준은 이것도 배포 이후 서로 다른 session 날짜에 두 번 이상이에요.

둘 다 2026-12-19 이후 이벤트만 세요. 만드는 동안 제가 직접 돌려 본 test가 스스로를 채점하지 못하게 하려는 거예요. 둘 중 하나라도 반증되면 B3의 은퇴 절차(ADR-086)를 따라요. 가이드를 고치거나 v1 자산을 commit 하나로 은퇴시키는 거죠.

둘 다 아직 판정이 나지 않았어요. 위에 쓴 건 전부 설계와 검사 묶음이지 결과가 아니에요. 두 기대치의 판정이 나오면 이 글을 업데이트할게요.

이런 관리 비용은 session이 끝난 뒤에도 남는 페이지에서만 값을 해요. 한 번 보고 버릴 debug 차트라면 카드 없이 `tmp/`에 두면 돼요. 정기 cloud routine이나 필수 commit 차단 장치도 저라면 미뤄 두겠어요. 서로 다른 두 날짜에 손으로 돌려 보고 누군가 그 페이지에 다시 찾아온다는 게 확인될 때까지요.

## 제가 가져다 쓸 부분

1. 페이지가 얼마나 오래 쓸모 있을지 묻고 그 답을 적어 둬요.
2. 사실은 Git에 두고 렌더링된 페이지는 전부 파생된 화면으로 다뤄요.
3. lifecycle 메타데이터는 중앙 registry가 아니라 페이지 옆에 둬요.
4. 모든 generator에 `--check` 모드를 주고 그 검사가 어디서 도는지 알아 둬요.
5. hash 검사에는 날짜를 정한 재검토와 독자 결과 기록을 짝지어요.
6. 페이지를 지우기 전에 prompt나 layout을 harvest해 두고 반복될 때만 승격해요.
7. 시스템 자체도 날짜가 정해진 반증 가능한 시험 운영에 올리고 은퇴 경로를 마련해 둬요.

생성된 페이지는 만들기 쉬워서 쉽게 버려도 될 것처럼 보여요. 하지만 믿고 쓰기까지는 비용이 커요. 그래서 페이지가 저장소에 자리를 얻으려면 누가 읽는지, 누가 맡는지, 언제 끝나는지부터 정해져 있어야 해요.

아직 독자에게 도움이 되는 페이지는 남기고 최신처럼 보이기만 하는 페이지는 지우는 harness. 제가 만들고 싶은 건 그런 harness예요.
