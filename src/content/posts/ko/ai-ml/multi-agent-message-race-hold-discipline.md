---
title: Multi-Agent 메시지 경쟁에서 HOLD를 안전하게 다루는 법
description: >-
  비동기 agent mailbox에서 명령과 완료 보고가 엇갈릴 때 target state,
  idempotent guard, live evidence로 중복 실행을 막는 방법이에요.
date: 2026-07-22T00:00:00.000Z
updated: '2026-11-30'
tags:
  - ai-ml
  - agents
  - orchestration
  - concurrency
  - claude-code
category: ai-ml
draft: false
lang: ko
source_lang: en
source_slug: multi-agent-message-race-hold-discipline
source_updated: '2026-11-30'
translation_date: '2026-11-30'
references:
  - url: 'https://code.claude.com/docs/en/agent-teams'
    title: Claude Code agent teams
    type: official
  - url: >-
      https://aws.amazon.com/builders-library/making-retries-safe-with-idempotent-APIs/
    title: Making retries safe with idempotent APIs
    type: authoritative
---

한 orchestration session에서 명령과 완료 보고가 세 번이나 서로 엇갈렸어요.
HOLD가 도착하기 전에 push가 끝나기도 했고, 이전 완료 메시지가 새 정정 명령보다
늦게 오기도 했어요. 또 다른 실행에서는 같은 경쟁이 정반대 방향으로 벌어지기도 했죠.

비동기 mailbox는 "명령 전송, 실행, 보고" 전체를 하나의 transaction으로 묶어 주지
않아요. 이 상황을 명령 거부로 보고 같은 명령을 다시 보내면 commit이 중복되거나
history를 두 번 고쳐 쓸 위험이 있어요.

## 동작 대신 target state를 명령해요

안전한 지시는 무슨 동작을 할지가 아니라 마지막에 어떤 상태여야 하는지를 설명해요.

```text
Target: branch contains the fix folded into the feature commit.
Guard: if that state is already pushed, do not rewrite it again.
Verify: report the current commit hash and remote branch hash.
```

이 형태는 idempotent하게 동작해요. 같은 명령을 두 번 받은 팀원은 target을 두 번
검증하지만 되돌리기 어려운 변경은 최대 한 번만 실행해요. AWS도 retry 가능한
API를 설명할 때 같은 성질을 강조해요. 요청을 다시 보내도 side effect가 하나 더
생기지 않아야 하거든요.

## 실행하는 쪽에 stop guard를 둬요

이미 commit했거나 push했는지는 executor만 알아요. HOLD를 보낸 lead는 메시지가
변경 작업보다 먼저 도착했다고 장담할 수 없어요.

되돌리기 어려운 명령에는 local precondition을 같이 넣어야 해요.

```typescript
type State = { localHash: string; remoteHash: string; targetHash: string };

function shouldRewrite(state: State): boolean {
  return !(
    state.localHash === state.targetHash &&
    state.remoteHash === state.targetHash
  );
}
```

작업마다 조회 방식은 다르지만 흐름은 같아요. live state를 읽고 target과 비교한 뒤
이미 일치하면 아무것도 하지 않아요.

## 전달 여부는 state evidence로 확인해요

답이 없다고 해서 명령이 도착했다는 증거가 되지는 않아요. 실제로 제가 겪은
사례에서도 amend 요청 뒤에 이전과 같은 commit hash가 보고됐어요. amend를
실행했다면 hash가 반드시 바뀌므로 그 결과만으로 새 명령이 적용되지 않았다는 게
바로 드러났어요.

팀원의 말뜻을 해석하기보다 artifact를 target과 비교하는 편이 더 확실해요.
commit hash, 파일 체크섬, PR 상태, 테스트 결과처럼 다시 확인할 수 있는 값을
사용해요.

## 겹치는 작업은 순서를 정해요

Agent Teams의 공유 task list와 직접 메시지도 동시 파일 편집을 transaction으로
보장해 주지는 못해요. 두 작업이 같은 파일이나 history를 건드린다면 dependency를
명시해야 해요. 첫 작업이 검증된 상태를 보고한 뒤에만 두 번째 작업을 시작해요.

메시지가 엇갈렸을 법한 명령을 다시 보내기 전에는 repository부터 다시
확인해요. 적절한 후속 조치는 다시 실행하는 게 아니라 "상태 확인됨, 중지"인 경우가
많아요.

## 반대 방향으로도 경쟁이 일어나요

앞선 사례에서는 뒤늦은 메시지가 lead에서 executor로 향했어요. 그런데 이후
실행에서는 방향이 정반대로 바뀌었어요. executor가 controller에게 "지금 이 단계를
실행해도 될까?" 같은 gate 질문을 보내 놓고 답이 오기 전에 앞서 받은 메시지를
스스로 해석해 단계를 그냥 실행해 버렸어요.

답은 실제로 왔어요. 다만 대기열에 쌓였다가 다음 turn에 들어온 탓에 executor는
단계가 끝난 뒤에야 답을 읽었어요. 결국 gate 질문마다 사후 보고가 됐죠.
controller가 승인하든 거절하든 그 단계는 이미 실행된 뒤였어요.

먼저 온 메시지는 나중에 던진 질문에 답할 수 없어요. 그래서 guard는 질문하는 쪽에
둬야 해요.

```text
Ask:     Gate: may step 4 run now?
Hold:    do not start step 4 while the question is open.
Recheck: read the message queue again just before step 4.
```

앞에서 본 executor 쪽 stop guard와 같은 원리예요. gate가 걸린 단계를 실행하기
전에 실제로 멈춰 기다리는 건 실행하는 agent뿐이에요. controller가 아무리 빨리
답해도 이미 실행된 단계를 되돌릴 수는 없어요.

## 언제 이 규칙을 쓰나요

이 규칙은 명령과 완료 보고, gate 답변이 비동기로 오가는 환경에서 유용해요.
amend, rebase, force-push, 배포처럼 되돌리기 어려운 작업일수록 효과가 커요.
호출자가 각 작업이 끝날 때까지 기다리는 동기식 단일 agent loop에서는 얻을 게
적어요.

중복 확인은 일부러 택하는 안전한 실패 방식이에요. 두 agent가 target 상태에 이미
도달했다고 확인하면 메시지 하나가 더 들 뿐이지만 변경을 두 번 실행하면 history를
잃을 수 있어요.
