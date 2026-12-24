---
title: 'new Date()는 2월 30일도 받아 줘요: JavaScript에서 날짜를 엄격하게 읽는 법'
description: 'new Date(string)은 2월 30일을 3월 2일로 바꾸고, 멀쩡한 날짜로 시작하는 id는 거부해요. 잘못된 입력마다 어떤 결과가 나오는지 살펴보고, 짧고 엄격한 parser와 Temporal에서 만난 함정 두 가지를 소개해요.'
date: 2026-10-02T00:00:00.000Z
updated: '2026-12-25'
tags:
  - general
  - javascript
  - date-parsing
  - temporal
category: general
draft: false
lang: ko
source_lang: en
source_slug: js-date-string-parsing-leniency
source_updated: '2026-12-25'
translation_date: '2026-12-25'
---

제가 만든 로그 분석 도구는 각 session이 60일 기간 안에 드는지 판단하려고 session 날짜를 읽어야 했어요. session id는 `2026-10-02-c33530fe-wrap`처럼 날짜로 시작해요. 그래서 코드는 id를 통째로 `new Date()`에 넘기고, 결과가 `NaN`이면 건너뛰었어요.

그렇게 건너뛴 id가 267개 중 230개였어요. 뒤에 붙은 글자 때문에 parser가 문자열을 읽지 못했고, `NaN` 검사는 "읽지 못했다"를 "기간 밖이다"로 바꿔 버렸어요. error는 없었고, 줄어든 합계도 그럴듯해 보였어요. test도 모두 통과했어요. test 데이터에는 깔끔한 `YYYY-MM-DD` 문자열만 있었거든요.

이 문제를 고치다가 같은 호출에서 정반대 문제도 찾았어요. `new Date("2026-09-31")`이 10월 1일을 돌려준 거예요. 필요한 날짜는 거부하고, 달력에 없는 날짜는 받아 준 셈이에요. 잘못된 입력에 `new Date(string)`이 어떻게 반응하는지부터 보고, 짧고 엄격한 parser를 만든 다음, 새로 나온 `Temporal` API가 어디까지 도움이 되는지 살펴볼게요.

## 잘못된 날짜를 `new Date()`에 넣으면

시간대를 `Asia/Seoul`(UTC+9)로 두고 Node 26.15.1과 Bun 1.5.0에서 실행했어요. 결과는 양쪽이 같았어요.

| 입력                       | `new Date(input).toISOString()` | 일어난 일                           |
| -------------------------- | ------------------------------- | ----------------------------------- |
| `2026-02-30`               | `2026-03-02T00:00:00.000Z`      | 3월로 넘어감                        |
| `2026-09-31`               | `2026-10-01T00:00:00.000Z`      | 10월로 넘어감                       |
| `2026-02-32`               | Invalid Date                    | 거부됨                              |
| `2026-13-01`               | Invalid Date                    | 거부됨                              |
| `02/30/2026`               | `2026-03-01T15:00:00.000Z`      | 3월로 넘어감, 현지 시간으로 읽음    |
| `2026-10-02-c33530fe-wrap` | Invalid Date                    | 날짜가 들어 있는데도 거부됨         |
| `2026-10-021`              | `2026-10-20T15:00:00.000Z`      | 현지 시간 10월 21일로 읽음          |
| `item 7`                   | `2001-06-30T15:00:00.000Z`      | 현지 시간 2001년 7월 1일로 읽음     |

(결과가 Invalid Date인 행에서 `toISOString()`을 부르면 `RangeError`가 나요. 그래서 이 행에는 `Date` 객체를 그대로 출력한 값을 적었어요.)

결과가 뒤섞여 있어서 문제를 놓치기 쉬워요. 13월과 32일은 거부하니까, 잠깐 확인해 보면 `Date`가 달력을 검사한다고 믿게 돼요. 두 runtime이 실제로 검사하는 건 일(day)이 1에서 31 사이인지예요. 2월 30일은 이 검사를 통과해요.

## 결과가 들쭉날쭉한 이유

[ECMAScript 명세](https://tc39.es/ecma262/multipage/numbers-and-dates.html)는 날짜를 주고받는 형식을 ISO 8601을 바탕으로 하나만 정해 뒀어요. `toString()`과 `toUTCString()`이 출력한 문자열도 `Date.parse()`가 다시 읽을 수 있어야 해요. 그 밖의 문자열을 만나면 엔진은 "may fall back to any implementation-specific heuristics or implementation-specific date formats", 즉 자기만의 방식으로 해석해도 돼요. `item 7`이 2001년의 어느 날이 되는 것도 이 때문이에요. 엔진이 숫자를 찾아서 짐작한 거예요.

표준 형식을 두고 명세는 "Strings that are unrecognizable or contain out-of-bounds format element values shall cause this function to return NaN."이라고 말해요. 읽을 수 없는 문자열이거나 범위를 벗어난 값이 있으면 `NaN`을 돌려주라는 뜻이에요. 13월은 범위를 벗어나요. 2월 30일은 좀 더 까다로워요. `02`와 `30`은 각각 자기 범위 안에 있고, 둘을 합쳤을 때만 불가능한 날짜가 되거든요.

이 경우는 엔진마다 결과가 달라요. [MDN의 `Date.parse()` 문서](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Date/parse)에는 비표준 문자열을 예로 든 표가 있어요. 여기서 `2014-02-30`은 Chrome과 Firefox에서 3월 2일이 되고 Safari에서는 `NaN`이 돼요.

Safari는 제가 직접 확인하지 못했어요. Bun 결과로도 결론을 낼 수 없어요. Bun은 Safari와 같은 엔진인 JavaScriptCore를 쓰는데, 제가 돌렸을 때는 날짜가 3월로 넘어갔거든요. 이 표가 지금도 맞다면 form에 넣은 같은 값이 어떤 브라우저에서는 error가 되고 다른 브라우저에서는 엉뚱한 날짜가 될 수 있어요.

시간대도 문자열 모양에 따라 달라져요. `2026-10-02`처럼 날짜만 있으면 UTC로 읽어요. `2026-10-02T00:00:00`처럼 offset 없이 시간을 붙이면 현지 시간으로 읽어요. 서울에서는 `2026-10-01T15:00:00.000Z`, 그러니까 하루 전이 돼요.

## 짧고 엄격한 parser

날짜처럼 생긴 부분만 잘라 내서 읽고, 결과를 다시 출력했을 때 같은 날짜가 나오는지 확인하면 돼요.

```js
const DATE_PREFIX = /^\d{4}-\d{2}-\d{2}(?!\d)/;

function parseDatePrefix(value) {
  const day = DATE_PREFIX.exec(value)?.[0];
  if (!day) return null;
  const date = new Date(`${day}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return null;
  return date.toISOString().startsWith(day) ? date : null;
}
```

단계마다 맡은 일이 하나씩 있어요.

- **정규식**은 문자열 앞에서 날짜를 꺼내요. 그래서 `-c33530fe-wrap` 같은 글자가 뒤에 붙어도 괜찮아요. 끝에 있는 `(?!\d)`는 "뒤에 숫자가 더 오지 않는다"는 뜻이고, `2026-10-021`을 걸러 내요.
- **`T00:00:00Z` 부분**은 시간대를 문자열에 직접 적어 줘요. 날짜만 있는 문자열은 원래 UTC로 읽으니 결과가 바뀌지는 않아요. 대신 다음에 코드를 읽을 사람이 그 규칙을 외우고 있지 않아도 돼요.
- **`NaN` 검사**는 13월과 32일을 처리해요.
- **되돌려 비교하기**는 Node나 Bun에 들어 있는 엔진처럼 날짜를 다음 달로 넘겨 버리는 엔진에서 2월 30일을 잡아내요. `Date` 객체에는 3월 2일이 들어 있고, ISO 문자열은 `2026-03-02`로 시작하니 입력과 달라요. `NaN`을 돌려주는 엔진이라면 바로 앞 검사에서 이미 걸러졌을 거예요.

| 입력                       | `parseDatePrefix(input)` |
| -------------------------- | ------------------------ |
| `2026-10-02-c33530fe-wrap` | 2026-10-02, UTC 자정     |
| `2028-02-29`               | 2028-02-29, UTC 자정     |
| `2026-02-29`               | `null`                   |
| `2026-02-30`               | `null`                   |
| `2026-10-021`              | `null`                   |
| `item 7`                   | `null`                   |

직접 만든 달력(달마다 다른 일수와 윤년 규칙)과도 비교해 봤어요. 생성한 문자열 638,022개에서 결과가 모두 일치했어요.

처음 배포한 버전은 더 길었어요. `Date.UTC(year, month - 1, day)`로 숫자에서 날짜를 만든 다음, 그 날짜에서 다시 꺼낸 연, 월, 일이 입력과 같은지 비교했어요. 요즘 날짜라면 잘 동작해요.

하지만 [`Date.UTC()`](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Date/UTC)에는 작은 연도에만 적용되는 규칙이 있어요. "Values from 0 to 99 map to the years 1900 to 1999". 서기 26년이 1926년으로 바뀌니 서기 100년보다 앞선 날짜는 실제로 있는 날짜라도 모두 거부됐어요. ISO 문자열을 비교하면 이 규칙을 피할 수 있어요.

## 거부한 값도 보이게 하기

parser를 고친 것만으로는 절반밖에 해결되지 않았어요. parser를 부르는 코드가 읽지 못한 값을 그냥 버리고 있었거든요. 지금은 분석 도구가 날짜를 읽지 못한 id도 함께 보여 줘요. 개수만 출력해도 문제는 눈에 띄어요.

```js
const ids = ["2026-10-02-c33530fe-wrap", "2026-02-30-aa11", "notes"];
const unreadable = ids.filter((id) => parseDatePrefix(id) === null);

if (unreadable.length > 0) {
  console.warn(`${unreadable.length} of ${ids.length} ids have no valid date`);
}
// 2 of 3 ids have no valid date
```

이런 줄이 하나만 있었어도 사라진 id 230개를 첫 실행에서 알아챘을 거예요. 실제처럼 뒤에 글자가 붙은 id도 test에 추가했어요. 아무 test도 실패하지 않은 건 데이터가 너무 깔끔했기 때문이니까요.

## Temporal이 도와주는 부분과 함정 두 가지

`Temporal`은 JavaScript에 새로 들어온 날짜와 시간 API예요. 시간도 시간대도 없이 달력 날짜만 담는 `Temporal.PlainDate`가 있고, 불가능한 날짜가 담긴 문자열은 거부해요.

```js
Temporal.PlainDate.from("2026-02-30"); // RangeError가 나요
```

MDN은 [`Temporal.PlainDate.from()`](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Temporal/PlainDate/from)을 2026년 12월부터 여러 브라우저에서 쓸 수 있게 된 기능으로 소개해요. 오래된 브라우저와 runtime에는 없다는 얘기예요. Node와 Bun에서 써 보니 함정이 두 가지 있었어요.

**객체는 문자열만큼 엄격하게 검사하지 않아요.** 달력에 없는 일(day)을 넣으면 기본 설정에서는 그달의 마지막 날로 옮겨 버려요.

```js
const parts = { year: 2026, month: 2, day: 30 };

Temporal.PlainDate.from(parts).toString(); // "2026-02-28"
Temporal.PlainDate.from(parts, { overflow: "reject" }); // RangeError가 나요
```

연, 월, 일을 따로 입력받는 form이라면 `{ overflow: "reject" }`를 넘기세요.

**앞부분을 잘라 낼 때는 여전히 조심해야 해요.** 뒤에 글자가 붙은 id를 넣으면 error가 나니까 날짜를 먼저 잘라 내야 해요. 이때 단순히 `slice(0, 10)`을 쓰면 망가진 값인 `2026-10-021`이 `2026-10-02`가 돼요. 있는 날짜지만 틀린 날짜예요. 그래서 `(?!\d)`가 붙은 정규식은 `Temporal` 앞에서도 쓸모가 있어요.

## 상황별로 고르기

| 상황                                                | 제가 고를 방법                                                  |
| --------------------------------------------------- | --------------------------------------------------------------- |
| `YYYY-MM-DD`로 시작하는 id, file 이름, key          | `parseDatePrefix`                                               |
| 사용자가 입력한 날짜, 2월 30일은 error여야 할 때    | `parseDatePrefix`, 또는 지원하는 환경이라면 `Temporal.PlainDate` |
| offset이 있는 전체 timestamp                        | offset을 보존하는 ISO 8601 parser, 또는 날짜 library            |
| 자유롭게 쓴 글이나 지역별 날짜 표기                 | 형식을 직접 지정하는 날짜 library                               |

form 입력값을 검사하기에는 두 함수 모두 부족해요. 날짜 말고 다른 것도 받아 주기 때문이에요. `parseDatePrefix`는 뒤에 붙은 글자를 일부러 허용하고, `Temporal.PlainDate.from()`은 `2026-10-02T10:00` 같은 전체 timestamp를 받아서 시간을 버려요. 문자열 전체가 `/^\d{4}-\d{2}-\d{2}$/`에 맞는지 먼저 확인하세요.

`parseDatePrefix`는 문자열이 들어온다고 가정해요. 다른 값이 오면 `exec()`이 먼저 문자열로 바꿔요. 그래서 날짜로 시작하는 배열은 통과하고, 문자열로 바꿀 수 없는 객체는 `TypeError`를 내요. type을 믿을 수 없는 JSON에서 id를 가져온다면 부르기 전에 `typeof value === "string"`을 확인하세요.

**`new Date(string)`은 문자열을 어떻게든 날짜로 바꿀 수 있다고 알려 줄 뿐, 그 문자열이 올바른 날짜였다고 알려 주지는 않아요.** 그 차이가 중요하다면 결과를 다시 문자열로 바꿔서 비교하세요.

## 참고 자료

- ECMAScript: [Date Time String Format](https://tc39.es/ecma262/multipage/numbers-and-dates.html#sec-date-time-string-format)과 [`Date.parse`](https://tc39.es/ecma262/multipage/numbers-and-dates.html#sec-date.parse)
- [MDN: `Date.parse()`](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Date/parse): 브라우저별 차이를 정리한 표
- [MDN: `Date`](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Date): UTC와 현지 시간 규칙
- [MDN: `Date.UTC()`](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Date/UTC)
- [MDN: `Temporal.PlainDate.from()`](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Temporal/PlainDate/from)
