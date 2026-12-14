---
title: '저장소 분리, 체감 결합도가 아니라 cross-cutting PR 비율로 결정해요'
description: >-
  얽혀 보인다는 느낌만으로 monorepo를 쪼개기 전에 Git 이력에서 cross-cutting PR
  비율과 시간대별 추이, 작성자 겹침부터 확인해요.
date: 2026-09-21T00:00:00.000Z
updated: '2026-12-14'
tags:
  - general
  - devops
  - architecture
  - transferable
category: general
draft: false
lang: ko
source_lang: en
source_slug: repo-split-cross-cutting-pr-rate
source_updated: '2026-12-14'
translation_date: '2026-12-14'
---

monorepo에서 frontend가 나머지 codebase와 너무 얽혀 보인다는 이유로 따로 떼어내자는 제안이 올라온 적이 있어요. 막상 Git 이력을 확인해보니 양쪽을 함께 건드리는 cross-cutting pull request(PR) 비율이 33%였어요. 더구나 발목을 잡던 의존성은 분리하려던 directory가 아니라 다른 곳에 있더라고요. 답답함 자체는 대개 진짜지만 원인은 엉뚱한 데서 찾곤 해요.

감만으로 저장소를 쪼개면 저장소만 둘로 늘고 골칫거리는 그대로 남기 쉬워요. 제게 도움이 된 건 저장소 구조를 두고 논쟁하기 전에 결정을 두 질문으로 나누고 commit 이력부터 확인하는 방식이었어요.

## 하나로 뭉뚱그려지는 두 가지 질문

저장소 분리 제안에서는 기술적으로 떼어낼 수 있는지와 나눈 뒤 계속 드는 변경 비용을 한데 섞어 논의하곤 해요. 둘을 갈라놓기만 해도 분리 계획을 쓰기 전에 논쟁이 상당 부분 정리돼요.

| 질문 | 살펴보는 대상 | 보통 걸리는 시간 | "예"가 보여주는 것 |
| --- | --- | --- | --- |
| **1. 이 경계를 끊을 수 있나요?** | build, test, type, deploy, import | 반나절 | 분리를 막는 기술적 장벽이 없음 |
| **2. 이 경계를 끊어야 하나요?** | 작업 단위 하나가 양쪽을 함께 건드리는 빈도 | 이력 점검 한 번 | 저장소 경계가 평소 작업 흐름에 부담을 주지 않음 |

첫 번째 질문에서는 코드 사이의 정적 관계를 따져요. 두 번째에서는 팀이 시간에 따라 codebase를 어떻게 바꾸는지 보죠. 제 경험상 결론을 가르는 쪽은 두 번째였어요.

기술적으로는 경계가 깔끔하게 끊어져도 결국 "나누지 않는다"는 결론이 나기도 해요. 어떤 directory를 별도 저장소로 옮길 *수* 있다는 사실만으로는 분리 뒤에 기능 세 개마다 PR 두 개를 맞춰 올려야 할지 전혀 알 수 없거든요.

## Git 이력에서 change coupling 측정하기

직감으로 논쟁하는 대신 저장소 이력에 쌓인 변경을 제안된 경계 기준으로 세 묶음으로 나눠요. Side A만 건드린 변경과 나머지 쪽만 건드린 변경, 양쪽을 모두 건드린 변경이죠.

먼저 `git log`에 [Git `git-log` 문서](https://git-scm.com/docs/git-log)의 두 flag를 붙여요. `--no-merges`는 "Do not print commits with more than one parent"(부모가 둘 이상인 commit은 출력하지 않는다)를 가리키고 `--name-only`는 "Show only the name of each changed file in the post-image tree"(변경 후 트리에서 바뀐 file 이름만 보여 준다)를 뜻해요. merge commit을 빼는 데는 이유가 있어요. 여기서는 단일 부모 기준으로 별도 file 목록을 담지 않아 그대로 두면 변경이 조용히 중복 집계되거든요. 숫자를 공유할 때는 이 제외 조건을 항상 같이 밝혀요.

아래 짧은 Python 3 script(Python 3.10+에서 확인했어요)는 이 `git log` 결과를 읽어 제가 확인하는 숫자 세 가지를 뽑아줘요.

```python
# measure_coupling.py로 저장
import sys
from collections import defaultdict

SIDE_A = sys.argv[1]  # 예: "frontend/"
if not SIDE_A.endswith("/"):
    SIDE_A += "/"

records = []
current = None

for raw in sys.stdin:
    line = raw.strip()
    if not line:
        continue
    if line.startswith("@@@"):
        if current is not None:
            records.append(current)
        sha, author, _subject = line[3:].split("|", 2)
        current = {"sha": sha, "author": author, "a": False, "b": False}
    elif current is not None:
        if line.startswith(SIDE_A):
            current["a"] = True
        else:
            current["b"] = True

if current is not None:
    records.append(current)

records.reverse()  # 오래된 순서대로 정렬
records = [r for r in records if r["a"] or r["b"]]


def pct(n: int, d: int) -> str:
    return f"{(n / d * 100):.1f}%" if d else "0.0%"


total = len(records)
cross = sum(1 for r in records if r["a"] and r["b"])
only_a = sum(1 for r in records if r["a"] and not r["b"])
only_b = sum(1 for r in records if r["b"] and not r["a"])

print(f"Boundary prefix : {SIDE_A}")
print(f"Total changes   : {total}")
print(f"Side A only     : {only_a} ({pct(only_a, total)})")
print(f"Other side only : {only_b} ({pct(only_b, total)})")
print(f"Cross-cutting   : {cross} ({pct(cross, total)})")

if total >= 3:
    step = total // 3
    slices = [
        ("Early third ", records[:step]),
        ("Middle third", records[step : 2 * step]),
        ("Recent third", records[2 * step :]),
    ]
    print("\nTrend across history thirds:")
    for label, chunk in slices:
        c = sum(1 for r in chunk if r["a"] and r["b"])
        print(f"  {label}: {c}/{len(chunk)} ({pct(c, len(chunk))})")

author_sides: dict[str, set[str]] = defaultdict(set)
for r in records:
    if r["a"]:
        author_sides[r["author"]].add("a")
    if r["b"]:
        author_sides[r["author"]].add("b")

both_authors = sum(1 for s in author_sides.values() if s == {"a", "b"})
a_authors = sum(1 for s in author_sides.values() if s == {"a"})
b_authors = sum(1 for s in author_sides.values() if s == {"b"})
print(
    f"\nAuthor overlap  : {both_authors}/{len(author_sides)} touch both sides "
    f"(Side A only: {a_authors}, Other only: {b_authors})"
)
```

후보 directory 경로를 넘겨 실행하면 돼요.

```bash
git log --no-merges --name-only --pretty=format:'@@@%H|%ae|%s' \
  | python3 measure_coupling.py frontend/
```

한 가지 짚고 넘어가야 할 점이 있어요. branch마다 자잘한 commit을 많이 쌓고 merge commit으로 합치는 저장소에서는 commit 단위로 세면 분리 비용이 왜곡될 수 있어요. 팀이 발을 맞춰야 하는 지점은 review와 merge라서 PR 단위로 세야 실제 조율 비용에 더 가까워요. `main`에 PR을 squash-merge하는 저장소라면 `main`의 non-merge commit 하나가 이미 PR 하나와 일대일로 맞아요. 그렇지 않다면 최종 결정을 내리기 전에 commit을 PR 단위로 묶거나 Git hosting API에서 merge된 PR의 file 목록을 직접 가져와 따져 보는 편이 좋아요.

## 세 숫자를 읽는 법

script는 숫자 세 개를 출력해요. 이 중 하나만 보면 분리했을 때 들 비용을 놓치기 쉬워요.

### 1. cross-cutting PR 비율

제안된 경계 양쪽을 함께 건드리는 PR의 비중이에요. 저장소를 나누고 나면 cross-cutting PR 하나하나가 두 저장소에 걸쳐 발을 맞춰야 하는 작업으로 바뀌어요. branch 두 개, review 두 번, CI 실행 두 번에 merge 순서까지 챙겨야 하죠.

제 경험상 cross-cutting PR이 ~10% 미만이면 분리 비용이 거의 없지만 3분의 1 안팎이면 평소 작업 흐름에 꾸준한 부담이 쌓여요. 그동안 겪은 사례에서 잡아둔 어림 기준이라 팀마다 선을 더 높게도 낮게도 그을 수 있어요. 그래도 실제 숫자를 꺼내 놓고 보면 모두가 같은 사실을 보며 이야기하게 돼요.

### 2. 이력 세 구간에 걸친 추이

이력을 초기·중기·최근 세 구간으로 나눠 보면 codebase가 커지면서 비율이 내려가는지 그대로인지 드러나요. 비율이 떨어지고 있다면 경계가 이미 자연스럽게 잡혀 가는 중이라 조금 기다릴수록 나중 분리 비용이 줄어요. 세 구간 내내 비슷한 수준이라면 시간만 지나서는 양쪽이 저절로 갈라지기 어려워요.

[CodeScene의 Change Coupling 가이드](https://codescene.io/docs/guides/technical/change-coupling.html)도 버전 관리 이력에서 같은 개념을 "Change Coupling means that two (or more) modules change together over time."(Change Coupling은 둘 이상의 module이 시간에 따라 함께 바뀐다는 뜻이다)라고 설명해요. 비율이 내려가는지 그대로 머무는지 살펴보면 최근 refactoring으로 경계가 느슨해지고 있는지도 한눈에 보여요.

### 3. 작성자 겹침

마지막 숫자는 기여자 가운데 Side A만 고치는 사람, 반대쪽만 고치는 사람, 양쪽을 다 손대는 사람이 각각 몇 명인지 보여줘요. 같은 개발자가 평소 양쪽을 함께 손대고 있다면 둘 사이에 저장소 경계를 세워 봤자 어차피 같은 사람이 두 저장소를 오가며 조율 부담만 떠안아요. 저장소를 나눠서 이득을 보려면 분리된 경계가 분리된 팀과 맞물려야 해요.

Martin Fowler가 쓴 [Conway's Law](https://martinfowler.com/bliki/ConwaysLaw.html) 글은 Melvin Conway가 처음 남긴 "Any organization that designs a system (defined broadly) will produce a design whose structure is a copy of the organization's communication structure."(넓은 의미의 시스템을 설계하는 조직은 어디든 그 조직의 의사소통 구조를 그대로 닮은 설계를 만들어 낸다)라는 문장을 인용해요. 한 팀이 매일 일하는 흐름 한가운데에 저장소 경계를 그으면 바로 그 의사소통 구조와 정면으로 부딪혀요.

## 저장소 분리가 역효과를 내는 네 가지 경우

숫자를 뽑아두면 도움이 되지만 분리를 논의할 때 여전히 자주 나오는 실수가 네 가지 있어요.

### 엉뚱한 directory에서 자르기

경계를 정하기 전에 정작 발목을 잡는 의존성이 어디에 있는지부터 찾아야 해요. 실제로 걸림돌이 되는 file이 엉뚱한 쪽에 여전히 묶여 남으면 팀은 두 저장소를 관리하는 부담만 떠안고 원래 골칫거리는 그대로 안고 가게 되죠. 제 생각엔 저장소를 나눴다가 가장 쉽게 후회하는 패턴이 바로 이거예요.

### 의존성 방향을 거꾸로 읽기

"하위 시스템 X와 얽혀 있다"는 불만도 막상 들여다보면 "하위 시스템 X가 우리 쪽에 의존하고 있다"일 때가 많아요. 의존성이 어느 쪽을 가리키는지에 따라 해법이 달라지죠. 그 directory를 별도 저장소로 옮긴다고 해서 이쪽 코드를 바꿀 때 X가 깨지는 일이 멈추지는 않아요. 보통 그걸 막아주는 건 버전을 붙여 공개한 interface예요.

### 검증 없는 contract 경계에서 쪼개기

경계 양쪽에 손으로 맞춰둔 type이나 payload는 한 저장소 안에서도 이미 슬금슬금 어긋나기 마련이에요. 저장소를 나누고 나면 PR 하나로 양쪽 정의를 함께 고칠 수 없으니 어긋남을 잡기도 고치기도 더 어려워져요. 먼저 OpenAPI schema나 공유 생성 type 같은 자동 생성 contract에 CI 검사를 붙인 뒤 다시 재 보면 돼요. 이 gate 하나만으로도 cross-cutting 비율이 내려가곤 해요.

### 조직 선례를 잘못된 범위로 읽기

제가 살펴본 사례에서는 조직 저장소 대부분이 frontend와 backend를 나누고 있었어요. 반면 같은 사람들이 더 최근에 만든 바로 옆 프로젝트는 일부러 monorepo 구조를 유지한 채 단위별 build 산출물과 범위를 좁힌 CI를 붙였죠. 조직 전체의 관행보다 이 가까운 사례에서 참고할 점이 훨씬 많았어요. 비슷한 시스템을 두고 같은 구성원이 가장 최근에 어떤 선택을 했는지 살펴보는 게 대개 더 믿을 만한 기준이에요.

## 되돌릴 수 있는 단계부터 시작하기

Git 이력과 CI pipeline, release 도구, 권한 체계가 한번 갈라지고 나면 저장소 분리를 되돌리는 데 큰 비용이 들어요. 팀이 저장소를 나눠서 얻으려는 효과는 대부분 monorepo 안에서도 먼저 시도해볼 수 있어요. 나중에 정말로 나누더라도 그 작업이 헛되지 않아요.

```mermaid
flowchart LR
    A["범위를 좁힌 CI와 단위별 build"] --> B["소유권 file(CODEOWNERS)"]
    B --> C["자동 생성 contract gate"]
    C --> D["cross-cutting PR 비율 재측정"]
    D -->|"낮고 팀 경계와 일치"| E["저장소 분리"]
    D -->|"여전히 높거나 작성자 겹침"| F["monorepo 유지, 경계 다듬기"]
```

이 앞 단계는 monorepo 안에서도 곧바로 효과가 나요. 단위별 build 산출물은 대기 시간을 줄여주고 소유권 file은 누가 무엇을 review할지 분명하게 정해줘요. 자동 생성 contract gate는 interface 어긋남을 merge 전에 잡아내고요. 운영하면서 알게 된 내용에 맞춰 고치기도 쉬운 데다 나중에 팀이 directory를 떼어내도 그대로 이어서 써요. 저장소 분리는 가장 되돌리기 어려운 결정이니 맨 마지막으로 미뤄두면 선택의 여지가 남아요.

## 이 점검이 유용할 때와 건너뛰어도 될 때

이 측정은 뚜렷한 필수 조건 없이 평소 작업 마찰에서 "이걸 별도 저장소나 package, service로 떼어내야 할까?" 같은 논의가 시작됐을 때 가장 쓸모가 커요.

반대로 다른 제약 조건이 이미 결론을 정해뒀다면 이력을 재 봐야 별 의미가 없어요. 분리된 접근 제어, 서로 다른 규정 준수 요건, 독립적으로 버전을 관리하는 산출물이 필요한 외부 사용처처럼 운영 경계가 분명한 사례가 그렇죠. 처음부터 새로 시작하는 프로젝트도 마찬가지예요. 아직 들여다볼 공유 commit 이력이 없으니 예상되는 팀 구조를 보고 판단해야 해요.

실제로 독립된 제품이라면 결이 조금 달라요. 양쪽이 서로 다른 사용자에게 각자 일정으로 출시되는데도 cross-cutting PR 비율이 높게 나온다면 대개 저장소만 옮겨서는 풀리지 않을 만큼 domain model이 얽혀 있다는 신호예요.

## 정리

monorepo가 얽혀 있다는 느낌은 상황을 들여다볼 충분한 계기가 되지만 그 느낌만으로 분리가 도움이 될지 판단하기는 어려워요. 경계를 나눌 *수* 있는지 확인하는 일은 기술 쪽 질문에만 답할 뿐이에요. commit 이력(cross-cutting PR 비율, 시간대별 추이, 작성자 겹침)을 보면 저장소를 하나 더 뒀을 때 매일 치를 비용이 드러나요. 이 숫자가 계속 높게 나온다면 두 저장소를 영구히 조율하는 부담을 떠안기보다 범위를 좁힌 CI나 contract gate처럼 저장소 안에서 되돌릴 수 있는 변화부터 시작하는 게 보통 더 나아요.

## 참고 자료

- [Change Coupling: Visualize Logical Dependencies (CodeScene Documentation)](https://codescene.io/docs/guides/technical/change-coupling.html): 함께 변하는 commit, 시간대별 추이, 팀 간 의존성 분석으로 change coupling을 정의하는 문서
- [Conway's Law (Martin Fowler)](https://martinfowler.com/bliki/ConwaysLaw.html): 시스템 구조가 조직의 의사소통 경계를 어떻게 반영하는지, architecture와 팀 분리가 왜 맞물려야 하는지 설명하는 글
- [Git Documentation: git-log](https://git-scm.com/docs/git-log): non-merge commit별 변경 경로를 확인하는 `--no-merges`와 `--name-only` 공식 문서
