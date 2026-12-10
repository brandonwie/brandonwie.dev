---
title: 'AI code review finding, 반영하기 전에 먼저 검증하기'
description: >-
  AI code review agent는 코드에 없는 문제를 지적하기도 해요. 한 review에서는 finding 23개 중
  2개가 triage 단계에서 false positive로 걸렸어요. 하나는 요청한 범위 밖의 file을 지적했고,
  다른 하나는 timezone에 따라 달라지는 Date 객체에 관한 규칙을 숫자를 반환하는 Date.now()에
  적용했어요. 두 false positive를 드러낸 check를 정리했어요.
date: 2026-04-28T00:00:00.000Z
updated: '2026-12-10'
tags:
  - ai-ml
  - code-review
  - agents
  - pr-review
category: ai-ml
draft: false
lang: ko
source_lang: en
source_slug: proactive-review-verification-pattern
source_updated: '2026-12-10'
translation_date: '2026-12-10'
---

PR 하나를 proactive review했을 때의 일이에요. AI agent 세 개가 변경 사항을 읽고
finding 23개를 냈는데 그중 두 개(8.7%)가 triage에서 false positive로
걸렸어요. triage는 finding마다 수정할지 말지를 정하는 단계예요. 검증을 거친
뒤에야 invalid로 드러난 finding도 두 개 더 있었어요.

여기서 proactive review는 제 도구에서 쓰는 말이에요. AI reviewer가 PR에 남긴
comment에 대응하는 방식과 달리, 제가 직접 변경 사항을 놓고 시작하는 review를
가리켜요.

AI code review agent는 diff와 프로젝트 규칙을 읽고 finding을 대량으로 만들어
내요. 그중 일부는 코드에 없는 문제를 이야기해요. 이런 finding이 목록에서 곧장
수정으로 넘어가면 아무 결함도 막지 못하는 코드 변경만 남아요.

이 글에서 false positive는 코드에 없는 결함을 보고하는 finding을 말해요.
triage에서 걸린 두 사례와 그 사례를 드러낸 check, 그리고 제가 checklist로 관리하는
false positive 유형(signature)을 차례로 다뤄요.

## vendor도 문서에 적어 두었어요

이 문제를 겪은 게 저만은 아니에요. GitHub은 Copilot agent의 application
card에서 Copilot code review의 한계 중 하나로 false positive를 꼽아요. review가 "검토한
코드에 실제로는 없거나 코드를 잘못 이해한 데서 나온 문제를 지적할 수 있다"고
적고 comment에 따라 조치하기 전에 먼저 검토해 달라고 해요([GitHub 문서](https://docs.github.com/en/copilot/responsible-use/agents#7-limitations)).

Claude Code의 Code Review 문서를 보면 여러 agent가 문제를 찾은 뒤 "검증
단계에서 후보 finding을 코드와 대조해 false positive를 걸러내는" 흐름으로
동작한다고 설명해요([Claude Code 문서](https://code.claude.com/docs/en/code-review#how-reviews-work)).

두 문서는 각자 자기 제품만 다루지만 조치하기 전에 확인할 대상으로 finding을
본다는 점은 같아요. 이 글에서 다루는 단계는 받는 쪽에 있어요. finding 목록과
수정 사이에 들어가요.

## finding이 틀리는 두 가지 방식

그 review에서 triage에 걸린 false positive 두 개는 성격이 서로 달랐어요.

### 범위 불일치(scope mismatch)

review 범위를 production 코드로 한정했는데도 agent 하나가 unit test file을
지적했어요. 요청한 범위 밖의 file이었으니 거기를 고쳤다면 헛수고였을 거예요.

이 유형은 잡기 쉬워요. finding에 적힌 file을 요청 범위와 비교하기만 해도 더
깊이 확인할 필요 없이 결론이 나요.

### 규칙 확대 적용(rule extrapolation)

두 번째 사례는 더 미묘했어요. 프로젝트에는 JavaScript `Date` 객체를 쓰지 말라는
규칙이 있었어요. 실행하는 머신의 timezone에 따라 `Date`가 다른 날짜를 보여 줄 수
있어서 만든 규칙이에요. 그런데 agent가 `Date.now()` 호출을 규칙 위반으로
지적했어요. 그 줄에 `Date`가 들어 있으니 문구는 맞아떨어졌지만 규칙이 막으려던
bug는 거기서 생길 수 없었어요.

저는 이걸 규칙 확대 적용(rule extrapolation)이라고 불러요. 넓게 쓰인 규칙을 원래
막으려던 실패의 범위를 넘어서까지 적용하는 거예요. 이때의 "수정"은 코드를 실제로
바꾸지만 그 변경이 막는 결함은 없어요.

## agent가 규칙을 넓혀 적용하는 이유

제 review에서 agent는 규칙을 어길 _수도 있는_ 코드를 짚어 내는 signal 생성에는
강했어요. 반면 규칙의 겉 문구와 의도를 구분하는 규칙 해석에는 약했어요.

제 경험으로는 프로젝트 규칙을 쓰는 방식도 원인 중 하나예요. `CLAUDE.md`나
`DEVELOPMENT.md` 같은 file에 있는 규칙은 이미 맥락을 아는 사람 독자를 위해 쓰일
때가 많아요. 제가 본 패턴은 이래요.

- "NEVER use X"는 보통 "bug를 일으키는 형태로는 X를 절대 쓰지 말라"는 뜻이에요.
  agent가 이걸 "X를 조금이라도 참조하면 금지"로 읽을 여지가 있어요.
- "Always Y"는 보통 "그 bug가 생기는 경우에는 Y"라는 뜻이에요. agent는 Y를
  모든 곳에 적용할 수 있어요.
- 예시가 하나뿐인 규칙은 같은 부류의 경우 전체를 가리킬 수도 있고 그 한 경우만
  가리킬 수도 있어요. agent가 늘 맞는 쪽으로 읽지는 않았어요.

Anthropic의 prompting 가이드도 지시문 전반을 두고 비슷한 이야기를 해요. "Add
context to improve performance" 항목에서 이유 없이 `NEVER use ellipses`만 적은
버전과 이유(text-to-speech 엔진이 말줄임표를 발음하지 못한다는 점)를 함께 적은 버전을
비교해요. 그리고 model이 그 설명으로부터 일반화할 수 있다고 말해요([Claude 문서](https://platform.claude.com/docs/en/build-with-claude/prompt-engineering/claude-prompting-best-practices#add-context-to-improve-performance)).
그 가이드는 code review가 아니라 prompt에 관한 내용이라서 저는 비유로
읽었어요. 막으려는 bug를 밝혀 둔 규칙이라면 읽는 쪽이 사람이든 model이든 그
규칙이 언제 적용되는지 가늠할 수 있어요.

## 검증 단계

이 단계는 severity가 medium 이상인 finding마다 수정 전에 실행해요. 먼저 범위를
확인하고 이어서 세 가지 질문을 던져요. 세 번째 질문은 앞의 두 질문을
뒷받침하는 역할이고 혼자서 결론을 내리지는 않아요.

```mermaid
flowchart TD
    F["Finding: file, severity, what, why, suggestion"] --> S{"File inside the requested scope?"}
    S -->|no| OUT["Skip: out of scope"]
    S -->|yes| C1["Check 1: what does the flagged value flow into?"]
    C1 --> C2["Check 2: what does the rule say, and which bug does it prevent?"]
    C2 --> C3["Check 3: does shipped code already use this pattern?"]
    C3 --> D{"What do the checks show?"}
    D -->|all support the finding| FIX["Fix"]
    D -->|any contradicts it| INV["Invalid: record why"]
    D -->|unclear| ASK["Ask before deciding"]
```

### Check 1: 값을 따라가 보기

agent가 "X가 규칙 Y를 위반한다"고 하면 첫 질문은 X가 어디로 가느냐예요. 규칙이
막으려는 실패가 일어날 수 있는 곳에 쓰이는지, 아니면 규칙과 상관없는 평범한
맥락에 쓰이는지 봐요.

아래는 지적받은 코드 대신 이 글용으로 쓴 코드예요. 실제 줄처럼
`Date.now()`를 변수에 담기만 하고 그 값을 `Date`로 바꾸지는 않아요.

```js
// elapsed.mjs: the kind of line the agent flagged under the "no Date" rule
const startedAt = Date.now();

await buildReport();

const elapsedMs = Date.now() - startedAt;
console.log(`report built in ${elapsedMs} ms`);

async function buildReport() {
	await new Promise((resolve) => setTimeout(resolve, 20));
}
```

`node elapsed.mjs`를 실행하면 `report built in 20 ms` 같은 줄이 찍혀요.
`Date.now()`는 숫자를 반환하는 static method예요. 반환값은
epoch(1970년 1월 1일 UTC 자정)부터 지난 millisecond 수예요([MDN](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Date/now)).
MDN 예제도 이 method를 같은 방식으로, 경과 시간을 재는 데 써요. 이 코드는
`Date` 객체를 만들지 않고 아무것도 날짜 형식으로 바꾸지 않아요.

### Check 2: 규칙과 그 규칙이 막는 bug를 다시 읽기

다음으로 agent가 요약한 내용이 아니라 규칙 원문을 다시 읽어요. 대부분의 규칙은
세 부분으로 되어 있어요.

- **명시된 규칙**: 넓게 쓰인 문구("never use X")
- **막으려는 bug**: 구체적인 실패
- **예시**: 흔히 나쁜 예와 좋은 예를 짝지어 겉모습을 보여 주는 부분

아래는 그런 구조로 된 규칙 예시예요. 이것도 이 글용으로 썼어요.

```markdown
## Dates

Never use `Date`. A `Date` formats in the local timezone of the process that
runs it, so the same value can show a different calendar day on a laptop and on
a server. Format calendar days with the shared date helper.
```

이 규칙이 설명하는 bug는 쉽게 재현돼요.

```bash
TZ=America/Los_Angeles node -e 'console.log(new Date("2026-03-01").toLocaleDateString("en-US"))'
# 2/28/2026
TZ=Asia/Seoul node -e 'console.log(new Date("2026-03-01").toLocaleDateString("en-US"))'
# 3/1/2026
```

같은 줄이 서로 다른 날짜를 출력해요. 바뀐 건 process를 실행할 때의 `TZ`
하나뿐이에요. 이게 바로 규칙이 막으려는 실패예요. 지적받은 코드는 `Date`를
만들지도, 날짜를 출력하지도 않으니 이 실패가 나타날 수 없어요. 지적받은 코드가
그 bug를 일으킬 수 없다면 문구가 맞아떨어지더라도 규칙은 그 코드에 적용되지
않아요.

### Check 3: ship된 코드에서 같은 패턴 찾기

마지막 check는 같은 module과 그 주변 module에서 지적받은 패턴을 찾아요.

```bash
git grep -n -F "Date.now()" -- src/
```

`-F`는 텍스트를 고정 문자열로 매칭하기 때문에 점이 wildcard로 쓰이지 않아요. 제
경우에는 같은 호출이 같은 module의 ship된 코드에 이미 있었어요.

review를 거쳐 ship된 코드에서 그 패턴이 자리 잡은 관례라면 거기에는 규칙이
적용되지 않는다고 받아들여졌다는 증거가 돼요. 다만 증명은 아니에요. ship된 코드도
규칙을 어길 수 있거든요. 그래서 이 check는 혼자 결론을 내리지 않고 앞의 두
check를 뒷받침해요. 제 review에서는 셋 중 가장 비용이 적게 들기도 했어요.

## 이 단계에 드는 비용

제 review에서 검증 단계는 finding 하나에 30초 정도 걸렸어요. 제 추정으로는
false positive를 그대로 반영해 고치는 쪽이 비용이 더 커요. 아래 수치는 측정값이 아니라
추정치예요.

| 비용             | false positive를 적용했을 때                    | false positive를 잡았을 때 |
| ---------------- | ----------------------------------------------- | -------------------------- |
| 코드 변경        | 수정 1건에 5-15분, test 작업은 별도             | 없음                       |
| review 재실행    | 다음 round에서 그 수정을 다시 지적하면 생길 수 있음 | 없음                       |
| 맥락 혼란        | 나중에 합류한 사람이 패턴이 왜 바뀌었는지 의아해할 수 있음 | 없음              |
| 막아 낸 결함     | 없음                                            | 없음                       |

finding 23개짜리 review에서 triage에 걸린 false positive 두 개를 그대로
적용했다면 수정 사이클 두 번을 허비했을 거예요. 검증 뒤에 invalid로 드러난
finding 두 개까지 적용했다면 낭비는 더 늘었을 거예요.

## false positive 유형(signature)

triage를 더 빨리 하려고 반복해서 나타나는 false positive 유형 다섯 가지를
checklist로 관리해요. 모두 실제 finding에서 출발했고 아래 예시는 일반화한
대체 예시예요.

| 유형                                  | 패턴                                              | 예시                                                                  |
| ------------------------------------- | ------------------------------------------------- | --------------------------------------------------------------------- |
| 범위 불일치(scope mismatch)           | review 범위 밖 file에 대한 finding                | review가 production 코드만 다루는데 unit test file을 지적             |
| 규칙 확대 적용(rule extrapolation)    | 넓은 규칙 문구를 의도한 범위 밖까지 적용               | "never use Date" 규칙을 근거로 `Date.now()`를 지적                   |
| 이미 다룬 경우(already covered)       | 다른 형태의 test가 있는데 "test 누락"으로 지적    | 더 넓은 test가 이미 검증하는 경우를 test되지 않았다고 보고            |
| 없는 코드 경로(code path does not exist) | 일부러 없는 X를 두고 "X를 추가해야 한다"고 지적   | 코드가 의도적으로 하지 않는 단계를 test하라는 요청                |
| 아키텍처 결정(architectural decision) | 설계를 설명하는 문서를 agent가 보지 못함          | 의도한 설계를 bug로 보고(설계 기록이 agent 시야 밖에 있었음) |

finding이 이 중 하나에 들어맞으면 바로 수정하지 않고 검증 단계로 보내요.

## 제 도구에서 이 단계가 들어가는 자리

제 b3 repository에 들어 있는 review 도구에는 이 단계가 들어갈 자리가 두 곳
있어요.

- proactive review에서는 agent가 변경 사항을 검토하고 triage 단계가
  finding마다 fix, skip, defer 중 하나를 고른 뒤 이유를 기록해요. check는
  finding을 fix로 표시하기 전에 들어가야 해요.
- reactive triage에서는 두 번째 단계에서 AI reviewer가 PR에 남긴 comment를
  분류해요(valid, invalid, good-to-have, controversial 외 몇 가지 범주). check는
  그 분류 시점에 들어가야 해요.

이 workflow는 finding이 왜 invalid였는지 기록하는 것으로 끝나요. 다음 review
round에서 사람이든 agent든 같은 finding을 다시 올리는 대신 그 판단 근거를 보게
하려는 거예요. reactive 단계는 한 가지 유형을 이미 이렇게 다뤄요. 새 comment를 proactive
review 기록과 대조하는 방식이에요. 이렇게 하면 proactive 단계에서 이미 반영한 수정을 나중에 AI reviewer가
지적하더라도 그 finding은 이미 다룬 경우(already covered)로 걸러져요.

## trade-off와 한계

- bulk apply는 빨라요. finding이 20개 이상인 목록을 한꺼번에 적용하면 시간이
  가장 많이 절약되지만 false positive 수정이 그대로 ship될 가능성도 가장
  높아요. 절충안으로는 bulk apply 전에 medium severity 이상인 finding의 file과
  "what" 정도는 읽어 보는 방법이 있어요.
- confidence label로는 두 경우가 갈리지 않았어요. 제 review에서 agent는 규칙 확대
  적용도 high confidence로 표시했어요. 그 confidence는 규칙이 적용된다는
  게 아니라 규칙 문구가 맞아떨어졌다는 사실을 반영하는 것처럼 보였어요.
- Check 3이 주는 건 증명이 아니라 증거예요. 자리 잡은 패턴이라도 실수일 수
  있어요.
- 세 가지 질문은 finding이 규칙을 근거로 든다고 가정하기 때문에 규칙 기반
  finding에 맞아요. 범위 check는 모든 finding에 적용돼요.
- severity 기준에도 대가가 있어요. medium 이상에서만 이 단계를 실행하면 비용은
  적게 들지만 low severity finding은 확인하지 않은 채로 남아요.

## 정리

AI review finding은 코드와 대조하는 check를 통과하기 전까지는 후보일
뿐이에요. 제가 직접 세어 본 한 review에서는 범위 비교 하나와 세 가지 질문(값이
어디로 가는가, 규칙이 막는 bug는 무엇인가, ship된 코드가 이미 이렇게 하고
있는가)이 false positive 두 개가 변경에 들어가는 걸 막았어요.

## 참고 자료

- [Application card: GitHub Copilot Agents, 7. Limitations](https://docs.github.com/en/copilot/responsible-use/agents#7-limitations)
- [Code Review: How reviews work (Claude Code docs)](https://code.claude.com/docs/en/code-review#how-reviews-work)
- [Prompting best practices: Add context to improve performance](https://platform.claude.com/docs/en/build-with-claude/prompt-engineering/claude-prompting-best-practices#add-context-to-improve-performance)
- [Date.now() (MDN Web Docs)](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Date/now)
