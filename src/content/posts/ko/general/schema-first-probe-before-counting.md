---
title: 'Column 이름은 가설이에요: 세기 전에 schema부터 probe하기'
description: >-
  어느 column에 Y가 들어 있는지 확인하기 전까지 Y의 개수는 별 의미가 없어요. 공개 농구
  dataset인 TrackID3x3에서 attribute라는 column에는 슛 event가 아니라 제가 읽기로는 선수
  식별 label이 들어 있었어요. 이를 드러낸 probe와 짧은 절차, 그리고 probe에 시간이 드는
  지점을 다뤄요.
date: 2026-05-13T00:00:00.000Z
updated: '2026-12-10'
tags:
  - general
  - ai-ml
  - transferable
category: general
draft: false
lang: ko
source_lang: en
source_slug: schema-first-probe-before-counting
source_updated: '2026-12-10'
translation_date: '2026-12-10'
---

2026-05-13에 TrackID3x3를 살펴보고 있었어요. 고정 카메라로 찍은 3x3 농구 영상에 선수 tracking을 붙인 공개 dataset이에요. `attribute`라는 column이 슛 event를 셀 자리처럼 보였는데 실제로는 다른 게 들어 있었어요.

"목표 Z에 쓸 만큼 Y가 dataset X에 들어 있나?" 같은 질문에는 빠른 답이 있어요. row나 column에서 Y처럼 보이는 token을 훑어 개수를 내놓는 한 줄짜리 명령이죠. 그런데 이번에 알게 된 게 있어요. 어느 column에 Y가 들어 있는지 무언가로 확인하기 전까지 그 개수는 아무 의미가 없어요. 그 전의 column 이름은 의미를 짐작한 것일 뿐이고 개수는 그 짐작을 잰 값이에요.

이 글에서는 그 사례와 함께, 확신에 찬 잘못된 개수가 나오는 두 가지 경로를 다뤄요. 개수를 세기 전에 의미부터 확인하는 짧은 probe 절차도 정리했어요.

## `attribute`라는 column

[TrackID3x3](https://github.com/open-starlab/TrackID3x3)에는 Indoor, Outdoor, Drone 세 subset이 있고 코트 위 선수 여섯 명의 bounding box가 들어 있어요. 영상 file은 따로 받고 ground-truth annotation file은 repository의 `ground_truth/` 디렉터리에 있어요. 제가 probe한 사본에서 `transformed_MOT_with_attributes/` 아래 있던 건 column이 다섯 개인 `.txt` file이었어요.

```text
frame, ID, x, y, attribute
```

MOT는 multi-object tracking의 약자예요. TrackID3x3 논문도 같은 약어를 써요. 제가 읽기로는 frame마다 추적된 선수 한 명당 row가 하나씩 있는 구조예요.

당시 하던 프로젝트는 슛 attribution을 다뤘어요. 그 관점에서 보면 `transformed_MOT_with_attributes`는 "슛 속성이 붙은 tracking 데이터"로 읽혀요. 마지막 column에 당연히 슛 label이 있을 거라는 게 순진한 해석이었어요. reviewer가 이 가정을 짚었고 column 값을 probe해 보니 답이 나왔어요. 값은 여섯 가지였고 저는 이렇게 읽었어요.

| 값                           | 접두어               | 접미어                         |
| ---------------------------- | -------------------- | ------------------------------ |
| `O_top`, `O_right`, `O_left` | `O` = 공격(offense) | 위치(top, right, left 중 하나) |
| `D_top`, `D_right`, `D_left` | `D` = 수비(defense) | 위치(top, right, left 중 하나) |

이 중 슛은 하나도 없어요. 이 값들의 정체는 [TrackID3x3 논문 4.1절](https://arxiv.org/html/2503.18282v2#S4.SS1)이 가장 그럴듯하게 설명해줘요. 저자들은 Indoor subset에서 선수마다 식별 label 두 가지를 정의해요. `team`은 offense 또는 defense이고 "영상 시작 시점에 선수가 공격 팀이었는지 수비 팀이었는지"를 나타내요. `initial_position`은 top, left, right 중 하나이고 "영상 시작 시점의 위치"를 나타내요. (Outdoor 선수는 대신 팀과 등번호로 식별해요.)

논문 어디에도 file의 `attribute` column 이름은 나오지 않아요. 그래서 여섯 값을 이 두 정의에 맞춘 건 데이터를 보고 내린 제 해석이에요. 이 해석대로라면 column에는 선수마다 소속 팀과 시작 위치가 들어 있어요. row에서 무슨 일이 일어났는지가 아니라 그 row가 누구에 관한 것인지 알려주는 식별 label이에요.

슛 event는 다른 곳에 있었어요. 바로 옆 `delimitation_frames/` 디렉터리에 자유 형식 event label이 적힌 CSV file로 들어 있었어요.

`attribute`부터 셌다면 결과는 정밀한 헛소리였을 거예요. 슛 event를 하나도 기록하지 않는 column을 두고 "TrackID3x3에는 슛 event가 N개 있다" 같은 문장이 진짜처럼 보이는 N과 함께 나왔겠죠.

## 잘못된 개수가 맞아 보이는 두 가지 경로

이 사례를 돌아보면 서로 다른 실패 유형 두 가지가 같은 구멍을 키운다고 봐요.

### 이름은 의미와 어긋나요

디렉터리나 column 이름은 field에 무엇이 들어 있을 수 있는지 알려줄 뿐이에요. 실제로 무엇이 들어 있는지는 말해주지 않아요. [The Quartz guide to bad data](https://github.com/Quartz/bad-data-guide#field-names-are-ambiguous)는 이 문제를 일반적인 말로 이렇게 짚어요. "데이터의 field 이름은 우리가 바라는 만큼 구체적인 적이 없지만, 누가 봐도 둘 이상의 뜻으로 읽힐 수 있는 이름은 특히 조심해야 한다."

`attribute`가 바로 그런 이름이에요. 슛을 다루는 프로젝트 입장에서는 슛 속성으로 읽혔지만 제가 데이터를 읽은 바로는 식별 label이 들어 있었어요. 값을 무언가로 확인하기 전까지 schema 이름을 개념에 짝짓는 건 추측이에요.

### 집계는 질문을 가려요

조건에 맞는 row에 `wc -l`을 돌린 결과나 pandas `value_counts()`에서 읽은 숫자 하나에는 왜 그 row를 골랐는지 기록이 남지 않아요. 제 경험으로는 그 숫자가 한번 보고서에 들어가면 "그런데 이 column이 정말 Y를 뜻해?"라는 질문이 잘 나오지 않아요. 제가 보기엔 보고서 모양을 갖추는 순간 아무도 얻어낸 적 없는 확신이 묻어나요.

## 의미가 먼저, 개수는 그다음

제가 적어 둔 해법은 집계하기 전에 probe 단계를 두는 거예요. 규칙은 두 가지예요.

1. 개념이 어느 file, column, field에 있는지 찾아요. 그 file의 row를 10개쯤 읽고 후보 column에 나오는 값의 종류를 개수와 함께 나열해요. 값이 그 개념에 어울리는지도 확인해요. 슛 event라면 `O_top`이나 `D_left`가 아니라 `FG success`나 `FG failure`처럼 보여야 해요.
2. schema를 확인한 뒤에만 세요. 그러면 개수는 발견이 아니라 측정이 돼요.

아래는 규칙 1을 shell probe로 옮긴 거예요. file 내용은 제가 본 다섯 column 구조를 본떠 지어낸 거예요. 좌표와 쉼표 구분자는 예시용으로 만든 것이고 여섯 label만 dataset에서 가져왔어요.

```bash
# Made-up sample: frame, ID, x, y, attribute (coordinates invented)
cat > tracks_sample.txt <<'EOF'
1,1,3.10,7.42,O_top
1,2,5.88,2.05,O_left
1,3,0.97,2.61,O_right
1,4,3.35,6.80,D_top
1,5,6.12,2.44,D_left
1,6,1.20,3.02,D_right
2,1,3.15,7.30,O_top
2,2,5.80,2.11,O_left
2,3,1.02,2.70,O_right
2,4,3.40,6.71,D_top
2,5,6.05,2.50,D_left
2,6,1.25,3.10,D_right
EOF

# Read about 10 raw rows.
head -n 10 tracks_sample.txt

# List each distinct value of the candidate column with its count.
cut -d, -f5 tracks_sample.txt | sort | uniq -c | sort -rn
```

두 번째 명령은 이렇게 출력해요.

```text
   2 O_top
   2 O_right
   2 O_left
   2 D_top
   2 D_right
   2 D_left
```

`cut -d, -f5`는 쉼표로 나눈 다섯 번째 field를 꺼내요. `sort | uniq -c`는 값마다 개수를 세고 `sort -rn`은 가장 많은 값을 맨 위로 올려요. 이 column을 후보에서 빼게 만드는 건 여섯 값을 직접 읽는 일이에요. 여섯 값은 팀과 위치를 가리킬 뿐 슛을 가리키는 값은 하나도 없어요. column 총계 하나만 봤다면 바로 그 점이 가려졌을 거예요.

맞는 후보가 없거나 둘 이상일 때 어떻게 할지까지 넣어도 전체 절차는 pseudo-code 몇 줄로 끝나요.

```text
Pseudo-code, not a runnable script.

For each "does dataset X contain enough Y" question:
    1. Where might Y live? List candidate file paths or columns.
    2. For each candidate, read N=10 rows + unique-value distribution.
    3. Reject candidates whose values are not in Y's semantic class.
    4. If no candidate survives → "Y not in dataset" is the answer.
       Stop. Count produces 0 / false-positive otherwise.
    5. If exactly one candidate survives → count.
    6. If >1 candidate survives → reconcile (often they're related
       but distinct: tracking column + event column, etc.).
```

4단계가 있어서 **없는** 데이터는 probe 단계에서 드러나요. dataset의 어느 column에도 Y가 담겨 있지 않다면 그 dataset으로는 개수 질문에 답할 수 없어요. 거기서 멈추면 대리 지표로 Y를 끌어내는 데 들 시간을 아껴요. 6단계는 TrackID3x3 구조와 맞아떨어져요. tracking file은 각 선수가 누구이고 어디 있는지 알려주고 event CSV는 무슨 일이 일어났는지 알려줘요. 둘 다 경기 데이터지만 답하는 질문이 달라요.

## 자유 형식 label은 세기 전에 정규화가 필요해요

event CSV에는 controlled vocabulary file, 즉 허용된 label 목록이 없었어요. 찾아낸 label 중에는 `FG failure`와 `FG success`가 있었고 같은 event를 두 가지로 적은 표기도 있었어요. 하나는 공백이 한 칸인 "Out of bounds"이고 다른 하나는 "of"와 "bounds" 사이에 공백이 두 칸 들어간 오타예요. 적힌 그대로 세면 이 오타 하나 때문에 한 event가 두 묶음으로 갈라져요.

아래 Python snippet은 이렇게 갈라지는 모습과 이를 합치는 방법 하나를 보여줘요. 목록은 지어낸 것이고 label 표기만 CSV에서 가져왔어요.

```python
from collections import Counter

labels = ["FG success", "FG failure", "Out of  bounds", "Out of bounds", "FG success"]

print(Counter(labels))
print(Counter(" ".join(label.split()) for label in labels))
```

출력은 이래요.

```text
Counter({'FG success': 2, 'FG failure': 1, 'Out of  bounds': 1, 'Out of bounds': 1})
Counter({'FG success': 2, 'Out of bounds': 2, 'FG failure': 1})
```

label을 공백 기준으로 쪼갠 뒤 조각을 공백 한 칸으로 다시 이으면 두 표기가 합쳐져요. OpenRefine의 기본 clustering 방식에도 같은 동작이 들어 있어요. [fingerprint 방식을 다룬 OpenRefine 문서](https://openrefine.org/docs/technical-reference/clustering-in-depth#fingerprint)는 단계를 이렇게 나열해요. 앞뒤 공백 제거, 소문자 변환, 문장 부호와 제어 문자 제거, 확장 서양 문자의 ASCII 변환, "문자열을 공백으로 구분된 token으로 나누기", token 정렬과 중복 제거, 그리고 "token을 다시 이어 붙이기"예요. 두 "Out of bounds" 표기가 같은 key를 얻는 건 이 쪼개기와 다시 잇기 덕분이에요. 앞뒤 공백만 지워서는 둘이 합쳐지지 않아요. 남는 공백이 label 끝이 아니라 안쪽에 있으니까요.

제가 보기에 방식마다 합치는 범위가 달라요.

| 방식                                                   | 합치는 범위                                       | trade-off                                                                                                                                                                  |
| ------------------------------------------------------ | ------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 공백 축약(`" ".join(s.split())`)                       | 공백 차이만                                       | 범위가 좁아요. 대소문자와 문장 부호 차이는 갈라진 채로 남아요                                                                                                              |
| OpenRefine fingerprint key                             | 공백, 대소문자, 문장 부호, 악센트, 단어 순서 차이 | 범위가 넓은 만큼 따로 둬야 할 label까지 합칠 수 있어요. token을 정렬하므로 같은 단어를 순서만 바꿔 쓴 두 label이 같은 key가 되고, 문서에도 ASCII 변환으로 서로 다른 이름일 가능성이 큰 두 이름이 합쳐지는 예가 나와요 |
| 관찰한 label을 하나씩 controlled vocabulary에 대응시키기 | 대응표에 적힌 것 전부                             | 관찰한 값의 전체 목록이 먼저 있어야 해요. 그 목록이 바로 probe의 결과물이에요                                                                                              |

## probe에 시간이 드는 지점

probe가 공짜는 아니에요. 제가 적어 둔 비용과 위험은 세 가지예요.

- dataset을 "이미 안다"고 생각하면 probe가 느리게 느껴져요. README를 훑어보고 나면 그런 기분이 들어요. 예를 들어 TrackID3x3 README는 attribute identification 단계를 돌리는 방법은 설명하지만 그 column에 어떤 값이 있는지는 나열하지 않아요. 제 TrackID3x3 probe에서는 후보 file 세 개 중 두 개가 뻔해 보였는데 그중 하나가 틀렸어요. 이 실수에서 제가 얻은 교훈은 훑어보기가 값 읽기를 대신하지 못한다는 거예요.
- false positive 개수가 굳어질 수 있어요. 제가 보는 위험은 이래요. 그럴듯하지만 틀린 숫자가 문서나 pull request 설명에 한번 들어가면 나중에 읽는 사람이 그 숫자를 인용할 수 있어요. 그러면 column 의미를 잘못 읽은 버그가 다른 결론을 떠받치는 토대가 돼요. 한 가지 대응책은 개수가 글의 핵심이더라도 probe 결과(어떤 column인지, 어떤 값인지)를 개수 옆에 함께 적어 두는 거예요.
- column 하나에 여러 종류의 row가 섞이기도 해요. TrackID3x3에서 본 건 아니고 예시로 드는 경우예요. `category` field가 어떤 row에는 슛 결과를, 다른 row에는 turnover 유형을 담고 있고 둘을 구분할 row 유형 field는 없을 수도 있어요. 값의 종류를 나열하면 섞인 게 보이지만 총계 하나로는 가려져요.

## 잘 맞을 때와 덜 필요할 때

저라면 이럴 때 꺼내 쓰겠어요.

- 낯선 dataset을 처음 분석할 때.
- "X를 전부 찾는" query를 review할 때. 저라면 "X는 어느 column에 있고, 그건 어떻게 알아요?"라고 묻겠어요.
- 자유 형식 column을 controlled vocabulary로 옮길 때. probe로 모은 관찰한 값 목록이 곧 migration의 입력이에요.

덜 필요한 경우도 있어요. 명시적 type이 붙은 Parquet file이나 Protobuf로 정의한 message처럼 type이 엄격하고 믿을 만한 schema 문서가 있는 column이 그래요. 다만 명시적 type이 정해주는 건 field의 type이지 의미가 아니에요. 그래서 이런 경우에도 probe는 sanity check로 여전히 쓸모가 있어요. 제가 보기엔 덜 급할 뿐이에요.

## 가져갈 점

"column = X인 row를 센다"는 측정이에요. "이 column은 X를 뜻한다"는 가설이에요. TrackID3x3 사례에서는 column 하나에 나오는 값의 종류를 읽는 것만으로 충분했어요. 개수를 세기도 전에 그 가설을 버렸고 세는 대상을 슛이 기록된 event CSV로 돌렸어요.

## 참고 자료

- [TrackID3x3 논문(arXiv 2503.18282v2), §4.1 Track-ID Task](https://arxiv.org/html/2503.18282v2#S4.SS1)
- [OpenRefine 문서: Clustering Methods In-depth, Fingerprint](https://openrefine.org/docs/technical-reference/clustering-in-depth#fingerprint)
- [The Quartz guide to bad data: Field names are ambiguous](https://github.com/Quartz/bad-data-guide#field-names-are-ambiguous)
- [TrackID3x3 dataset repository](https://github.com/open-starlab/TrackID3x3)
