---
title: '문서 Reconciliation: source 우선순위는 기계적으로 적용해야 해요'
description: >-
  spec이 충돌할 때 어느 source가 이기는지 정해 놓고도 같은 문서의 충돌 네 곳에서
  더 구체적인 source를 이기게 했어요. 여기서 얻은 결론은 이래요. 순서는 모든 충돌에
  적용하고 하위 source에는 빈 곳만 채우게 해요. 같은 순위끼리의 충돌은 날짜로
  정하고, 대체된 기록은 지우지 말고 표시해 둬요.
date: 2026-05-05T00:00:00.000Z
updated: '2026-12-10'
tags:
  - process
  - documentation
  - ai-collaboration
  - reconciliation
category: process
draft: false
lang: ko
source_lang: en
source_slug: doc-reconciliation-source-priority-discipline
source_updated: '2026-12-10'
translation_date: '2026-12-10'
---

여러 spec source를 하나의 작업 문서로 합치면서 맨 위에 source 우선순위 목록을 둔 적이 있어요. 두 source가 서로 다른 말을 할 때 어느 쪽이 이기는지 정해 둔 목록이었죠. 그런데 정작 더 구체적으로 보이는 source를 이기게 했어요. 그 문서의 충돌 네 곳에서 실제로 따른 순서는 design flow가 맨 앞이었어요. 그러니 맨 위에 적어 둔 규칙은 말뿐이었어요.

그 일이 어떻게 벌어졌고 어떻게 드러났는지, 그 뒤에 어떤 절차를 정리했는지 차례로 짚어 볼게요. 우선순위 목록만으로는 풀리지 않는 문제도 두 가지 다뤄요. 같은 순위의 기록끼리 부딪히는 경우와 진 쪽 기록을 어떻게 처리할지예요.

## 문서 하나에 source 여러 개

reconciliation 문서는 서로 다른 시점에 다른 목적으로 쓰인 source를 하나의 operative spec으로 모아요. 구현할 때 기준으로 삼는 단 하나의 문서예요. 제 경우엔 source가 이랬어요. 제품 요구사항 문서(PRD), Figma 디자인에서 가져온 UX flow, 그 flow가 생기기 전에 쓴 구현 계획, 그리고 동료 AI agent가 같은 source로 따로 만든 reconciliation이에요.

이런 source는 서로 겹치는 데가 있는데 거기서 가끔 말이 달라요. 문서 위쪽에 두는 우선순위 목록은 이런 불일치를 미리 정리해 두려는 장치예요. 제 목록은 이런 모양이었어요(이름과 목록은 단순화했어요).

```text
Source priority (when sources conflict):

1. prd.md                 - product requirements, the source of truth
2. design-flow.md         - UX detail taken from the design files
3. implementation-plan.md - plan written before the design flow existed
```

목록 자체는 명확했어요. 문제는 제가 그 목록을 적용한 방식에 있었어요.

## 선언한 순서가 어떻게 뒤집혔나

이 함정에는 알아보기 쉬운 모양이 있어요. 어떤 지점에서 PRD는 모호한데 design flow는 구체적이면 구체적인 쪽이 정답처럼 느껴져요. 그래서 그쪽이 이기지만 선언한 순서를 뒤집었다는 사실은 문서 어디에도 남지 않아요.

이런 판단이 한 번뿐이라면 재량으로 넘어갈 수도 있어요. 제 문서에서는 한 번이 아니었어요. 충돌 네 곳에서 실제 우선순위는 flow가 먼저였어요. 맨 위 목록을 믿은 독자라면 그 네 충돌이 어떻게 결정됐는지 잘못 알았을 거예요.

이 문제는 제가 직접 잡지 못했어요. 문서를 다 쓰고 나서 다시 읽으면 이미 들어 있는 선택을 확인하는 쪽으로 흐르곤 했어요. review에서 잡혔는데 단서는 두 문서가 서로 달랐다는 점이었어요. AI coding agent인 Codex가 같은 source를 따로 reconcile했어요. Codex는 우선순위를 제대로 지켰고 제 문서는 그러지 못했어요. 동료 reviewer나 같은 source를 독립적으로 reconcile하는 동료 agent는 우선순위 규칙을 처음부터 새로 적용해요. 제가 다시 읽을 때는 못 보던 게 비교할 때 보인 이유도 그거라고 생각해요.

인상 하나를 더 적어 둘게요. 어디까지나 인상일 뿐이에요. 우선순위가 흐트러지면 인용도 따라 흐트러지는 것 같아요. 순서가 한번 느슨해지면 문서의 인용 지도(citation map)도 더 빨리 낡아요. 줄 번호는 어긋나고 source는 자기가 권위를 갖지 않는 지점에서 인용돼요.

## 우선순위를 가이드라인이 아닌 알고리즘으로 다루기

이 일에서 제가 얻은 결론은 선언한 우선순위를 기계적인 알고리즘으로 다루는 거예요. 모든 충돌 블록에서 매번 같은 방식으로 돌리고 제 직감과 어긋나는 곳에서도 예외를 두지 않아요. 충돌마다 이렇게 해요.

1. 그 지점을 다루는 source를 모두 적어요.
2. 우선순위를 위에서부터 차례로 훑어요. 그 지점을 다루는 source 중 우선순위가 가장 높은 쪽이 기본으로 이겨요.
3. 우선순위가 낮은 source도 _noted but overridden_(기록은 남기되 뒤집힘)으로 문서에 남겨요. 독자 눈에는 보이지만 권위는 없어요.
4. 우선순위가 가장 높은 source가 모호하면(오타가 있거나, 두 갈래가 서로 모순되면) 그렇다고 명시하고 다음 source로 fallback해요. fallback 자체는 괜찮지만 말없이 넘어가면 안 돼요.
5. 더 구체적인 source가 상위 source를 넘어설 수 있는 건 상위 source가 아무 말도 하지 않는 부분뿐이에요.

코드로 옮기면 절차는 짧아요. 아래 Python sketch는 f-string을 쓰기 때문에 Python 3.6 이상이 필요해요. 예제에 나오는 폴더 공유 기능은 지어낸 예시예요.

```python
PRIORITY = ["prd.md", "design-flow.md", "implementation-plan.md"]
AMBIGUOUS = "<ambiguous>"  # the source speaks to the point, but reads two ways


def resolve(point, statements):
    """Resolve one conflict. `statements` maps a source to what it says
    about `point`. A source that is silent on the point is left out."""
    lines = [f"### {point}"]
    winner = None
    for source in PRIORITY:  # top-down, every time
        if source not in statements:
            continue  # silent: a lower source may fill the gap
        said = statements[source]
        if winner is None and said == AMBIGUOUS:
            lines.append(f"- {source}: ambiguous here, falling back (flagged)")
        elif winner is None:
            winner = source
            lines.append(f"- {source}: {said} (wins)")
        else:
            lines.append(f"- {source}: {said} (noted but overridden)")
    if winner is None:
        lines.append("- no source settles this: open question")
    return "\n".join(lines)


print(resolve("Who can delete a shared folder", {
    "prd.md": "only the folder owner",
    "design-flow.md": "every member sees a Delete button",
}))
print()
print(resolve("Where the app goes after a delete", {
    "prd.md": AMBIGUOUS,
    "design-flow.md": "back to the parent folder",
    "implementation-plan.md": "back to the home screen",
}))
print()
print(resolve("Delete dialog animation", {
    "design-flow.md": "fade in over 200 ms",
}))
```

실행하면 지점마다 충돌 블록이 하나씩 출력돼요. operative 문서에 실제로 들어갈 형태 그대로예요.

```text
### Who can delete a shared folder
- prd.md: only the folder owner (wins)
- design-flow.md: every member sees a Delete button (noted but overridden)

### Where the app goes after a delete
- prd.md: ambiguous here, falling back (flagged)
- design-flow.md: back to the parent folder (wins)
- implementation-plan.md: back to the home screen (noted but overridden)

### Delete dialog animation
- design-flow.md: fade in over 200 ms (wins)
```

첫 번째 블록이 바로 그 함정의 모양이에요. 삭제 버튼은 design flow 쪽이 더 구체적이지만 PRD가 이 지점을 다루고 있으니 design flow가 져요. 두 번째 블록은 fallback이에요. PRD가 모호하니 문서에 그렇다고 적고 다음 source가 결정해요. 세 번째 블록은 구체적인 하위 source를 정당하게 쓰는 경우예요. PRD에는 animation 얘기가 전혀 없으니 design flow가 빈자리를 채워요.

어려운 부분은 코드가 해 주지 않아요. 어떤 source가 그 지점을 다루는지, 침묵하는지, 모호한지 가르는 일에는 여전히 판단이 필요해요. loop가 없애 주는 건 하위 source가 더 좋아 보일 때 순서를 건너뛸 여지예요.

## 구체성은 tie-breaker가 아니에요: WHAT과 HOW

제 경우엔 구체성이 강력한 tie-breaker처럼 느껴졌는데 잘못 고른 기준이었어요. 저는 layer를 이렇게 나눠요. 규칙이라기보다는 heuristic이에요. 우선순위가 높은 source는 _무엇이_ 일어나야 하는지를 말하고 우선순위가 낮은 source는 _어떻게_ 보이는지를 말할 때가 많아요.

| Layer | 주로 담기는 내용                                     | 보통 누가 맡나(제 heuristic)                               |
| ----- | ---------------------------------------------------- | ---------------------------------------------------------- |
| WHAT  | 규칙, 권한, 성공 조건, 무엇이 일어나야 하는지        | PRD 같은 우선순위가 높은 source                            |
| HOW   | 시각 요소, animation, keyframe, asset 경로와 binding | design flow 같은 우선순위가 낮은 source가 다뤄도 되는 영역 |

이렇게 나누면 PRD가 한 번도 언급하지 않은 animation을 design flow가 추가하는 건 빈자리를 채우는 일이에요. 반면 PRD가 삭제를 허용하지 않는 사용자에게 design flow가 삭제 버튼을 보여 주는 건 규칙을 뒤집는 일이에요. 뒤의 경우를 앞의 경우처럼 다루는 게 제가 말하는 layer 혼동이에요.

## 계약 실무에서 찾은 비슷한 사례

계약 실무에는 선언된 source 우선순위와 꽤 닮은 사례가 있어요. 미국 연방 조달 규정(Federal Acquisition Regulation)에는 계약 문서의 순위를 정하는 표준 조항 48 CFR 52.215-8(Order of Precedence, Uniform Contract Format)이 있어요. 조항은 "[Any inconsistency in this solicitation or contract shall be resolved by giving precedence in the following order:](https://www.law.cornell.edu/cfr/text/48/52.215-8)"(이 입찰 요청서나 계약에 불일치가 있으면 다음 순서대로 우선권을 주어 해결한다)라는 문장으로 시작해요. 이어서 맨 위의 Schedule(specifications 제외)부터 맨 아래의 specifications까지 다섯 종류의 문서를 나열해요.

제 문서가 잃어버린 성질이 바로 이 조항이 첫머리에 밝혀 둔 거예요. 하나의 순위를 모든 불일치에 적용하고 최상위 문서가 매끄럽게 읽히지 않을 때도 예외를 두지 않는 거죠. 저는 이 조항을 비유로만 가져왔어요. 조항은 문서화 표준이 아니에요. software spec도, 뒤집힌 내용을 보이게 남기는 일도, 모호한 상위 문서도 다루지 않아요. 그 목록에서 specifications가 맨 마지막이라는 점은 구체적인 source의 함정과 겹쳐 보여요. 하지만 조항은 그 순서의 이유를 밝히지 않으니 이 겹침은 비슷한 사례일 뿐 근거는 아니에요.

## 두 기록의 순위가 같을 때

우선순위 목록은 source에 순위를 매길 뿐이라 같은 순위의 두 기록이 부딪히면 할 말이 없어요. 저는 나중에 다른 건에서 이 문제를 만났어요. 권위 수준이 같은 제 기록 두 개가 어떤 fix를 누가 맡는지를 두고 엇갈렸어요. 하나는 한 task의 진행 노트에 있던 승인이었어요. 다른 하나는 다른 task의 결함 목록에 나중에 적힌 결정이었어요. 우선순위로는 풀 수 없었고 날짜로 풀렸어요.

이럴 때 제가 따르는 관례는 최신순이에요. 더 나중 기록이 이겨요. 이 방식은 두 기록 모두에 날짜가 있어야만 통해요. 날짜가 없으면 같은 순위끼리의 충돌은 아예 풀기 어려워요. 어디까지나 제 관례일 뿐 이 글에서 인용한 자료가 정해 둔 건 아니에요.

관련해서 알게 된 게 하나 더 있어요. 권한이 늘 실제로 작업하는 task에 있지는 않아요. 어떤 task가 승인을 받은 fix도 다른 task의 산출물에 기록된 결정 때문에 그 task에서 빠질 수 있어요. 그래서 task 사이의 reconcile은 구현한 뒤보다 구현하기 전에 하는 편이 제게는 더 안전해 보였어요.

## 진 기록은 지우지 말고 표시해 두기

나중 기록이 이긴 뒤에도 예전 기록은 어딘가에 둬야 해요. 제가 정리해 둔 해법은 주석을 달되 절대 지우지 않는 거예요. 예전 승인은 그대로 보이게 두고 무엇이 그걸 대체했는지 가리키는 표시를 붙여요. 지어낸 예시로 보면 이런 모양이에요.

```markdown
- 2026-03-02: Approved. The export task fixes the date-format bug.
  **Superseded 2026-03-09** by the reporting task's defect list, which
  assigns this fix to the reporting task. Kept for the record.
```

Michael Nygard의 architecture decision record(ADR) 에세이도 architecture 결정에서 같은 선택을 해요. "[If a decision is reversed, we will keep the old one around, but mark it as superseded.](https://www.cognitect.com/blog/2011/11/15/documenting-architecture-decisions)"(결정이 뒤집히면 예전 결정은 남겨 두되 superseded로 표시한다)라고 적혀 있어요. 같은 에세이에는 나중 ADR이 어떤 결정을 바꾸거나 뒤집으면 예전 ADR을 deprecated나 superseded로 표시하고 대체한 ADR을 참조로 달 수 있다는 내용도 있어요. 다만 에세이에서 말하는 대체는 날짜 비교가 아니라 새 ADR에 명시적으로 기록하는 결정이에요. 그러니 에세이가 뒷받침하는 건 예전 기록을 남기고 표시하는 쪽이에요. 제 최신순 관례까지 뒷받침하지는 않아요.

절대 지우지 않는 제 나름의 이유는 한 걸음 더 나아가요. 예전 기록을 지우면 그 대체가 짐작이 아니라 따져 본 결과였다는 증거까지 사라져요. 이 부분은 Nygard가 아니라 제 생각이에요.

## 수고를 들일 만한 경우

제가 이 절차를 꺼내 쓸 만한 곳은 이래요.

- 요구사항, 디자인, 계획, 동료 review처럼 source를 셋 이상 합치는 종합 문서
- 사람이든 AI agent든 작성자가 공식적으로 권위 있는 source보다 더 구체적인 source에 끌릴 수 있는 문서
- 두 agent가 같은 source로 각자 문서를 만드는 cross-agent reconciliation. 제 경우엔 두 문서가 서로 달랐던 덕분에 위반이 드러났어요.

괜한 부담이 되는 곳은 이래요.

- 풀어야 할 충돌이 없는 단일 source 문서
- source가 모두 같은 말을 하는 경우. 여기서는 절차가 아무 일도 하지 않아요. 합의된 규칙을 적는 것으로 충분해요.
- 공식적인 권위가 중요하지 않은 개인 메모

대가는 길이와 번거로움이에요. 이 절차는 답이 뻔해 보이는 곳도 빼지 않고 모든 충돌마다 충돌 블록을 써요. 그런데 제 문서의 어긋남도 더 구체적인 source가 더 나은 답처럼 보이던 판단에서 나왔어요. 또 더 좋아 보이는 구체적인 답 대신 모호한 상위 답을 남길 수도 있어요. 4단계의 명시적인 모호함 표시가 그럴 때의 안전밸브예요. 이 표시가 있으면 fallback이 독자 눈에 보이는 곳에 남아요.

## 정리

선언한 우선순위가 곧 알고리즘이고 모든 충돌에 적용돼요. 하위 source는 어떻게 보이는지를 더 자세히 채울 수는 있어도 상위 source의 규칙을 뒤집을 수는 없어요. 상위 source가 모호하면 fallback하기 전에 문서에 그렇다고 밝혀요. 같은 순위끼리의 충돌에는 날짜가 필요해요. 진 기록은 지우지 않고 대체한 기록을 가리키는 표시와 함께 제자리에 둬요. 제 경우엔 같은 source를 따로 reconcile한 결과 덕분에 문제를 값싸게 잡았어요. 제가 다시 읽어서는 잡지 못한 문제였어요.

## 참고 자료

- [Documenting Architecture Decisions (Michael Nygard)](https://www.cognitect.com/blog/2011/11/15/documenting-architecture-decisions): 뒤집힌 결정을 남겨 두고 superseded로 표시하는 방식
- [48 CFR 52.215-8 - Order of Precedence, Uniform Contract Format](https://www.law.cornell.edu/cfr/text/48/52.215-8): 계약 문서 사이의 고정된 우선순위. 이 글에서는 비유로 썼어요.
