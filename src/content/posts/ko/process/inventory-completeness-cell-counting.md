---
title: '"완전한 목록"이라는 말에는 실행 가능한 cell 수 검증이 필요해요'
description: >-
  locale별 i18n key처럼 축이 여럿인 목록에서는 요약 문구가 빈 항목을 가리기 쉬워요.
  채운 범위를 cell 수로 적고 모든 열을 펼친 뒤 script로 검증해요.
date: 2026-05-05T00:00:00.000Z
updated: '2026-12-14'
tags:
  - process
  - documentation
  - i18n
  - verification
category: process
draft: false
lang: ko
source_lang: en
source_slug: inventory-completeness-cell-counting
source_updated: '2026-12-14'
translation_date: '2026-12-14'
---

문서 review 중에 3개 locale의 23개 key를 빠짐없이 채웠다는 국제화(i18n) 목록이 올라온 적이 있어요. 모든 key가 순서대로 나열돼 있어서 얼핏 보면 끝난 것처럼 보였죠. 그런데 reviewer가 원본 CSV(comma-separated values) file을 cell 하나하나 확인해 보니 번역이 수십 개나 비어 있었어요.

key와 locale, 역할과 권한처럼 축이 둘 이상인 목록에서는 늘 같은 문제가 생겨요. "23개 key 모두 채움" 같은 요약은 한쪽 축에서는 맞는 말이라도 다른 축의 큰 구멍을 가려버려요. cell 단위로 채운 범위를 적고 확인하지 않으면 문서를 훑어보는 쪽에서는 차이를 알기 어려워요.

## 요약 문구가 빈칸을 가리는 방식

3개 locale(`en`, `ko`, `ja`)로 관리하는 가상의 23개 key onboarding namespace(`onboarding.*`)를 예로 들어볼게요. 상단 요약에는 이렇게 적혀 있어요.

> `onboarding.*` 아래 **23개 key**, `en` / `ko` / `ja` 모두 채움.

이 목록의 네 그룹을 cell 단위로 풀어보면 이래요.

| 그룹 | key 수 | 채워진 locale | 전체 cell | 채워진 cell | 빈 cell |
| --- | --- | --- | --- | --- | --- |
| `onboarding.intro.*` | 8 | `en`, `ko`, `ja` | 24 | 24 | 0 |
| `onboarding.hint.*` | 12 | `en`만 | 36 | 12 | 24 |
| `onboarding.shared.*` | 2 | `en`, `ko`, `ja` | 6 | 6 | 0 |
| `onboarding.fallback.*` | 1 | `en`만 | 3 | 1 | 2 |
| **합계** | **23** | — | **69** | **43** | **26** |

23개 key 행은 모두 들어 있어요. 하지만 cell 단위로 보면 69개 중 26개가 비어 있어요. 전체 matrix의 3분의 1이 넘죠.

내용을 압축해 적어두면 이런 빈칸이 감쪽같이 숨어요. 같은 항목을 한 줄 요약으로 쓴 경우와 모든 열을 펼친 표로 쓴 경우를 비교해 볼게요.

```markdown
<!-- Condensed: skims like a finished row -->
- `onboarding.hint.shortcut` — "Press Enter to continue"
```

```markdown
<!-- Explicit N × M grid: gaps stand out immediately -->
| Key | en | ko | ja |
| --- | --- | --- | --- |
| `onboarding.intro.title` | Welcome | 환영해요 | ようこそ |
| `onboarding.hint.shortcut` | Press Enter to continue | MISSING (PM owns) | MISSING (PM owns) |
```

locale마다 열을 따로 두면 빠진 번역이 주변 글에 묻히지 않고 바로 눈에 띄어요.

## 빠짐없이 채웠는지 검증하는 다섯 가지 습관

`N × M`이나 그 이상 차원의 목록이라면 아래 다섯 가지 습관으로 막연한 완료 선언을 reviewer나 script가 직접 검증할 수 있게 바꿔요.

1. cell 수로 명시해요. "완전한 23개 key 목록" 대신 "23개 key × 3개 locale = 69개 cell, 69개 모두 채움"처럼 적어요. 숫자는 reviewer가 직접 확인할 수 있지만 "완전한" 같은 단어는 대개 눈으로만 넘겨요.
2. 모든 항목은 행으로, 모든 축은 열로 풀어요. 한 축을 문장으로 뭉개버리는 요약 목록이나 `"see CSV"` 같은 참조, 병합된 cell은 쓰지 않아요.
3. 언뜻 채워진 것처럼 보이는 placeholder는 피해요. `TBD`, `N/A`, `see above`, `-`, em dash(`—`) 같은 문자열은 표를 훑어볼 때 실제 값처럼 지나가기 쉬워요. 아직 값이 없다면 사람과 script 모두 미완성으로 처리하도록 `MISSING (PM owns)`처럼 눈에 띄게 표시해요(이 표기 형식은 아래 참고 자료에서 가져온 게 아니라 제 나름의 관례예요).
4. 마지막 수정 뒤에 수를 다시 세어봐요. 간단한 `grep -c '|'`나 줄 수 확인만으로도 review 의견을 반영하는 과정에서 추가되거나 빠진 행을 잡아내요.
5. matrix가 여러 PR에 걸쳐 바뀌면 cell 수 검증을 지속적 통합(CI)으로 옮겨요. 몇 주씩 커지는 표는 누군가 행만 고치고 상단 요약을 잊는 순간 바로 어긋나거든요. 선언한 수와 채워진 cell 수가 다를 때 실패하는 검사가 없으면 이런 어긋남을 막기 어려워요.

## 실행 가능한 cell 수 검증

손으로 세는 방식은 처음 한 번은 통하지만 나중 PR에서 표를 고치는 순간 바로 깨져요. 짧은 script 하나만 붙여두면 cell 수 확인이 반복해서 돌아가는 CI 검사가 돼요.

아래 Python 3 script는 선언한 key 수와 locale 목록을 기준으로 CSV locale matrix를 검사해요. locale 열이 빠져 있거나 key가 중복되면 실패해요. cell이 비어 있거나 placeholder나 `MISSING` 표시가 남아 있어도 마찬가지예요.

```python
# save as check_inventory.py
import csv
import sys

PLACEHOLDERS = {"", "-", "—", "tbd", "todo", "n/a", "see above", "see csv"}


def check_matrix(path: str, expected_keys: int, locales: list[str]) -> int:
    with open(path, newline="", encoding="utf-8") as fh:
        reader = csv.DictReader(fh)
        fieldnames = reader.fieldnames or []
        missing_cols = [loc for loc in locales if loc not in fieldnames]
        if missing_cols:
            print(f"FAIL missing locale column(s): {', '.join(missing_cols)}")
            return 1
        rows = list(reader)

    expected_cells = expected_keys * len(locales)
    seen_keys: set[str] = set()
    duplicates: list[str] = []
    hidden_gaps: list[tuple[str, str, str]] = []
    explicit_gaps: list[tuple[str, str, str]] = []

    for row in rows:
        key = (row.get("key") or "").strip()
        if key in seen_keys:
            duplicates.append(key)
        seen_keys.add(key)

        for loc in locales:
            val = (row.get(loc) or "").strip()
            if val.lower().startswith("missing"):
                explicit_gaps.append((key, loc, val))
            elif val.lower() in PLACEHOLDERS:
                hidden_gaps.append((key, loc, val or "<empty>"))

    populated = len(rows) * len(locales) - len(hidden_gaps) - len(explicit_gaps)
    print(f"Keys     : {len(rows)} (declared {expected_keys})")
    print(f"Cells    : {populated}/{expected_cells} populated")
    print(f"Hidden   : {len(hidden_gaps)} empty/placeholder cell(s)")
    print(f"Explicit : {len(explicit_gaps)} marked MISSING")

    if duplicates:
        print(f"  FAIL duplicate key(s): {', '.join(duplicates)}")
    for key, loc, val in hidden_gaps[:5]:
        print(f"  FAIL hidden gap  : {key} [{loc}] = {val!r}")
    for key, loc, val in explicit_gaps[:5]:
        print(f"  FAIL explicit gap: {key} [{loc}] = {val!r}")

    failed = (
        len(rows) != expected_keys
        or bool(duplicates)
        or bool(hidden_gaps)
        or bool(explicit_gaps)
    )
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(check_matrix(sys.argv[1], int(sys.argv[2]), sys.argv[3].split(",")))
```

em dash(`—`), `TBD`, 명시적인 `MISSING` 표시가 섞인 3개 key 예시로 실행하면 코드 1로 종료해요.

```bash
python3 check_inventory.py sample_inventory.csv 3 en,ko,ja
```

```text
Keys     : 3 (declared 3)
Cells    : 5/9 populated
Hidden   : 2 empty/placeholder cell(s)
Explicit : 2 marked MISSING
  FAIL hidden gap  : onboarding.hint.shortcut [ko] = '—'
  FAIL hidden gap  : onboarding.hint.shortcut [ja] = 'TBD'
  FAIL explicit gap: onboarding.fallback.offline [ko] = 'MISSING (PM owns)'
  FAIL explicit gap: onboarding.fallback.offline [ja] = 'MISSING (PM owns)'
```

이 script는 번역이 자연스러운지까지 가려내지는 못해요. 대신 "완료"라고 적힌 제목 뒤에 빈 cell 26개가 숨어 있는데도 review에서 아무도 못 보고 넘어가는 더 단순한 문제를 잡아줘요.

## build 도구와 검증 표준이 같은 원칙을 적용하는 방식

다른 분야에서도 같은 문제를 겪고 같은 방식으로 풀어요. 요약을 믿지 않고 모든 항목을 하나씩 나열하는 거예요.

지역화 분야에서는 [Android Lint의 `MissingTranslation` 검사](https://googlesamples.github.io/android-custom-lint-rules/checks/MissingTranslation.md.html)가 이 규칙을 "If an application has more than one locale, then all the strings declared in one language should also be translated in all other languages."(앱에 locale이 둘 이상이면 한 언어에 선언된 모든 문자열은 다른 모든 언어에도 번역되어야 한다)라고 분명하게 밝혀요. 빠진 번역은 기본으로 오류 처리해요. 번역하지 않을 문자열이라면 `translatable="false"`를 붙이거나 `donottranslate.xml`에 넣어 명시적으로 제외해야 해요. 번역을 비워두는 것만으로는 일부러 뺀 걸로 보지 않아요.

시스템 공학에서도 [NASA Systems Engineering Handbook (Appendix D: Requirements Verification Matrix)](https://www.nasa.gov/reference/appendix-d-requirements-verification-matrix/)이 같은 구조를 써요. 서술형 요약 대신 요구사항 충족 여부를 한 행씩 추적하죠. 문서에는 "The matrix should identify each “shall” by unique identifier and be definitive as to the source, i.e., document from which the requirement is taken."(matrix는 각 “shall” 요구사항을 고유 식별자로 구분하고 출처, 즉 그 요구사항을 가져온 문서를 명확히 밝혀야 한다)라고 적혀 있어요. 이 지침서는 Markdown i18n 표가 아니라 공식 항공우주 검증을 다루기 때문에 여기서는 비유로만 가져왔어요. 그래도 항목마다 한 줄씩 따로 잡아야 빠진 부분이 요약 속에 묻히지 않고 드러난다는 점은 같아요.

## 작은 목록이 review를 그대로 통과하는 이유

요약 문구는 쓰기는 쉽지만 확인하는 데 품이 많이 들어요. "23개 key 모두 채움"이라고 적는 데는 2초면 충분하죠. 숫자를 세는 부담만 고스란히 문서를 검토하는 쪽으로 넘어가요. 처음에 `23 × 3 = 69 cells`라고 적어두면 다소 깐깐해 보여서 건너뛰기 쉽지만 사실 reviewer가 따로 계산할 수고를 덜어주는 일이에요.

행을 압축해 적으면 문제가 더 커져요. key 옆에 영어 문자열만 붙여두면 얼핏 훑어볼 때 다 채워진 것처럼 보여요. `en | ko | ja` 열을 따로 나누면 script를 돌리기도 전에 빈칸이 바로 드러나요. 큰 matrix는 손으로 관리하기 어려워 일찍부터 도구를 붙이지만 10~30행짜리 작은 목록은 어중간한 규모라 사각지대에 놓이기 쉬워요. 작성자는 줄글 요약을 적고 reviewer는 누군가 이미 수를 셌겠거니 넘어가거든요.

[문서 reconciliation에서 선언한 source 우선순위](/ko/posts/doc-reconciliation-source-priority-discipline)를 다룰 때도 같은 패턴을 겪었어요. 문서 맨 위에 적어둔 규칙이라도 항목마다 하나씩 적용하지 않으면 금방 무너져요.

## cell 수 검증을 써야 할 때와 건너뛰어도 될 때

고정된 두 축 이상을 빠짐없이 다루는 기준표 문서라면 cell 수를 분명히 적고 검증 script를 붙일 만해요.

- i18n key 목록(`keys × locales`)
- 규칙·test 조합표(`rules × test cases`)
- component 상태표(`components × states`)
- 권한표(`roles × resources`)
- 호환성표(`features × platforms`)

형식이 맞지 않는 곳에는 오히려 불필요한 부담이 돼요.

- 행과 열로 나눌 수 없는 순수 줄글 문서
- 작업 중이라고 분명히 표시한 초기 초안이나 메모
- 전체를 빠짐없이 다루는 대신 대표 예시만 보여주려는 문서(이럴 때는 "완료" 대신 "대표 예시"라고 적어요)

물론 표 너비가 커지고 관리할 작은 script도 하나 늘어나요. locale이나 platform을 전부 별도 열로 펼치면 Markdown 표가 가로로 길어지고 diff도 시끄러워지죠. 계속 관리하는 기준 문서라면 이 수고를 감수할 만하지만 한 번 쓰고 버릴 메모에는 과해요.

## 정리

축이 둘 이상인 목록에서는 행 수만으로 빠짐없이 채웠다고 말할 수 없어요. cell 수(`N × M = K cells`)를 함께 적고 각 축에 별도 열을 둬서 빈칸이 바로 드러나게 해요. 빠진 값은 `-` 같은 placeholder 뒤에 숨기지 말고 눈에 띄게 표시해 둬요. 여러 PR을 거치며 계속 바뀌는 표라면 수동 review에만 기대지 말고 작은 CI script로 cell 수를 검증하는 편이 나아요.

## 참고 자료

- [Android Lint: MissingTranslation (Incomplete translation)](https://googlesamples.github.io/android-custom-lint-rules/checks/MissingTranslation.md.html): key별·locale별 번역 누락을 검사하고 번역하지 않을 문자열은 명시적으로 제외하도록 요구하는 공식 Android Open Source Project lint 검사
- [NASA Systems Engineering Handbook, Appendix D: Requirements Verification Matrix](https://www.nasa.gov/reference/appendix-d-requirements-verification-matrix/): 검증 matrix에 각 요구사항의 고유 식별자와 출처를 적도록 안내하는 공식 지침(이 글에서는 항목 단위 검증의 다른 분야 비유로 썼어요)
