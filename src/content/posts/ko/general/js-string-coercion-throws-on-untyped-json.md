---
title: 'String()과 template literal은 type을 알 수 없는 JSON 객체에서 error를 내요'
description: 'String(value), template literal, join(), localeCompare()는 {"toString": null} 같은 JSON 객체에서 TypeError를 내요. 문자열 변환이 실패하는 이유, 이 문제를 피하는 label helper 하나, 그리고 JSON.stringify()도 깨지는 경우를 살펴봐요.'
date: 2026-10-02T00:00:00.000Z
updated: '2027-01-02'
tags:
  - general
  - javascript
  - type-coercion
  - json
category: general
draft: false
lang: ko
source_lang: en
source_slug: js-string-coercion-throws-on-untyped-json
source_updated: '2027-01-02'
translation_date: '2027-01-02'
---

[날짜를 엄격하게 읽는 법을 다룬 이전 글](/ko/posts/js-date-string-parsing-leniency)에서 제 로그 분석 도구가 날짜를 읽지 못한 session id를 그냥 버리지 않고 모두 목록에 남기도록 고쳤어요. 로그 검사기는 `sessions`가 있는지만 확인했어요. 문자열이 아닌 항목도 그대로 검사를 통과해 새 목록에까지 들어왔죠.

목록을 만드는 코드는 날짜를 못 읽은 id를 `String(a.session).localeCompare(String(b.session))`으로 정렬하고 각 줄을 template literal로 출력했어요. 같은 묶음 안에 `{"toString": null}`과 `"unknown"`이 함께 들어오자 정렬할 때 `TypeError: Cannot convert object to primitive value`가 났어요. `{"toString": null}`이 혼자 들어왔을 때는 정렬은 통과했지만 대신 출력 줄에서 error가 났어요. 이전 버전이 exit 0으로 마쳤던 로그에서 CLI가 exit 1로 끝났어요.

첫 patch는 문자열이 아닌 id도 처리하려고 만든 거였고 test에서도 문자열이 아닌 값이 진단 결과에 들어가는지 확인했어요. 하지만 문자열로 바꿀 때 error가 나는 객체를 넣은 test는 하나도 없었어요. 검사기가 이미 통과시키는 test 데이터로 reviewer가 이 crash를 잡아냈죠. 이제 type을 알 수 없는 JSON에서 JavaScript 문자열 변환이 왜 error를 내는지부터 짚고 이 문제를 피하려고 만든 label helper와 `JSON.stringify()`도 깨지는 경우까지 살펴볼게요.

## 문자열 변환 지점마다 `{"toString": null}`에서 error가 나요

Node v24.20.0에서 JSON 값을 문자열로 바꾸는 흔한 방법 네 가지는 모두 `{"toString": null}`에서 같은 `TypeError`를 내요.

```js
const value = JSON.parse('{"toString": null}');

String(value);            // TypeError: Cannot convert object to primitive value
`${value}`;               // TypeError: Cannot convert object to primitive value
[value].join();           // TypeError: Cannot convert object to primitive value
"a".localeCompare(value); // TypeError: Cannot convert object to primitive value
```

이 가운데 가장 놓치기 쉬운 건 `localeCompare()`예요. 인자도 문자열로 바꾸기 때문에 왼쪽이 확실한 문자열이라도 오른쪽 값 type을 알 수 없으면 error를 막지 못해요.

네 가지 모두 객체를 문자열로 바꿀 때 `"string"` hint로 ECMAScript 추상 연산인 [`ToPrimitive`](https://tc39.es/ecma262/multipage/abstract-operations.html#sec-toprimitive)를 거쳐요([MDN 문자열 변환 문서](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/String#string_coercion)에서도 같은 내용을 다뤄요). `JSON.parse()`가 만든 일반 객체에는 `Symbol.toPrimitive`가 없으니 엔진은 그다음 단계인 [`OrdinaryToPrimitive`](https://tc39.es/ecma262/multipage/abstract-operations.html#sec-ordinarytoprimitive)로 넘어가요.

`"string"` hint를 받으면 `OrdinaryToPrimitive`는 `toString`을 먼저 찾고 그다음에 `valueOf`를 찾아요. 호출할 수 있는 속성이면 바로 실행해서 객체가 아닌 첫 결과를 돌려줘요. JSON에는 함수를 담을 수 없어서 `JSON.parse()`로 만든 객체에 자체 `"toString"` key가 있으면 거기에는 늘 `null`이나 문자열 같은 데이터가 들어있어요.

이 속성이 호출할 수 없는 값으로 `Object.prototype.toString`을 가려버리니까 엔진은 `toString`을 건너뛰고 대신 `Object.prototype.valueOf()`를 불러요. `valueOf()`는 객체 자기 자신을 돌려주죠. 두 단계 모두 원시 값을 만들지 못하니 `OrdinaryToPrimitive`가 `TypeError`를 내요.

`toString` key가 없는 일반 객체에서는 error가 나지 않지만 문자열 변환을 거치면 원래 어떤 값이었는지 정보가 사라져요. `String({ id: 1 })`은 다른 일반 객체와 똑같이 `[object Object]`가 되고 `` `${["x"]}` ``는 문자열 `"x"`와 같은 `x`가 돼요. 서로 다른 값이 똑같이 출력되고 정렬돼요.

## 정렬과 출력에 함께 쓰는 label helper 하나

문자열이 아닌 값을 모두 `"[non-string]"` 같은 고정 문구로 바꿔도 crash와 `[object Object]` 출력은 피할 수 있어요. 정작 진단 결과가 보여줘야 할 잘못된 값까지 가려버린다는 게 문제죠. 대신 문자열이 아닌 값에만 `JSON.stringify()`를 부르면 진짜 문자열은 그대로 두고 나머지 JSON 값은 `toString()`을 건드리지 않은 채 읽을 수 있는 문자열로 바꿔요.

고친 코드에서는 정렬과 출력 모두 helper 하나를 거치게 했고 각 항목에는 원래 값을 그대로 남겨뒀어요.

```js
function sessionLabel(value) {
  return typeof value === "string" ? value : String(JSON.stringify(value));
}

entries.sort(
  (a, b) =>
    a.key.localeCompare(b.key) ||
    sessionLabel(a.session).localeCompare(sessionLabel(b.session)),
);

for (const entry of entries) {
  console.log(`  - ${sessionLabel(entry.session)} | ${entry.key}`);
}
```

이 한 줄짜리 helper도 부분마다 맡은 일이 하나씩 있어요.

- `typeof value === "string"`은 정상 문자열 id를 그대로 둬요. 유효한 문자열은 출력도 정렬 순서도 바뀌지 않죠.
- [`JSON.stringify()`](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/JSON/stringify)는 `ToPrimitive`나 `toString()`을 부르지 않고 열거 가능한 자체 속성을 직접 읽어요. `JSON.parse()`에서 나온 값이 `{"toString":null}`, `["x"]`, `7`, `null`처럼 원래 형태를 유지한 문자열로 돌아와요.
- 바깥 `String()`은 `undefined`를 처리해요. JSON에는 `undefined`, 함수, symbol을 담을 수 없고 이런 값이 들어오면(예를 들어 항목에 `session`이 빠져있을 때) `JSON.stringify()`는 문자열 대신 `undefined`를 돌려줘요. 이걸 `"undefined"`로 바꿔두면 뒤에 이어지는 `.localeCompare()`가 언제나 문자열을 받아요.

| 값                   | `String(value)`   | `sessionLabel(value)` |
| -------------------- | ----------------- | --------------------- |
| `"2026-10-02-wrap"`  | `2026-10-02-wrap` | `2026-10-02-wrap`     |
| `{"toString": null}` | `TypeError`       | `{"toString":null}`   |
| `{"id": "s-1"}`      | `[object Object]` | `{"id":"s-1"}`        |
| `["x"]`              | `x`               | `["x"]`               |
| `7`                  | `7`               | `7`                   |

항목에 원래 값을 그대로 두는 것도 놓치면 안 돼요. 진단 객체를 살펴보는 쪽에서 미리 문자열로 바뀐 값 대신 문자열이 아닌 원본 값을 그대로 받거든요.

Node v24.20.0에서 여러 JSON label을 `localeCompare()`로 정렬해 보니 `LC_ALL`을 비워뒀을 때와 `C`, `C.UTF-8`, `en_US.UTF-8`, `ko_KR.UTF-8`, `POSIX` 환경 모두에서 순서가 같았어요. 이 locale 전부에서 순서가 유지되니까 test에 기대 순서를 바로 고정해 둘 수 있어요.

## `JSON.stringify()`도 깨지는 경우

일반적인 `JSON.parse()` 결과라면 `JSON.stringify()`는 error를 내지 않아요. 다만 중첩이 아주 깊은 입력은 예외예요. 배열을 100,000단계로 중첩해 보니 Bun 1.5.0에서는 `JSON.parse()`가 통과한 뒤 `JSON.stringify()`가 `RangeError`를 냈어요. Node 26.15.1에서 기본 `JSON.stringify()`는 같은 배열을 처리했지만 들여쓰기 인자를 넘기자 `RangeError`가 났어요.

`BigInt` 값과 순환 참조 객체는 `TypeError`를 내요. `JSON.parse()`에서는 둘 다 나오지 않으니 이런 error는 프로그램 다른 곳에서 메모리에 직접 만든 객체에 이 helper를 재사용할 때만 나타나요.

신뢰할 수 없는 입력이나 공용 진단 코드에서는 `JSON.stringify()`를 `try`/`catch`로 감싸고 실패하면 Node의 [`util.inspect()`](https://nodejs.org/api/util.html#utilinspectobject-options)로 넘기세요. `util.inspect()`는 같은 100,000단계 중첩 배열을 넣었을 때 Bun 1.5.0과 Node 26.15.1 모두에서 문자열을 돌려줬어요.

```js
import { inspect } from "node:util";

function safeLabel(value) {
  if (typeof value === "string") return value;
  try {
    return String(JSON.stringify(value));
  } catch {
    return inspect(value);
  }
}
```

error는 나지 않지만 주의할 점이 하나 더 있어요. 문자열과 숫자가 겹치는 문제예요. 숫자를 JSON으로 바꾸면 따옴표가 붙지 않아서 `sessionLabel(7)`과 `sessionLabel("7")` 모두 `"7"`을 돌려줘요. 호출하는 쪽에서 `"7"`과 `7`을 구분해야 한다면 type 표시를 따로 붙이거나 문자열도 `JSON.stringify()`를 거쳐 따옴표가 남게 하세요.

## test 하나로 정렬 crash를 놓친 이유

원래 정렬 비교 함수는 `a.key.localeCompare(b.key)`를 먼저 확인하고 두 항목의 key가 같을 때만 session으로 동률을 가렸어요. `{"toString": null}` 항목이 하나만 들어있는 test 데이터로는 동률 비교에 아예 닿지 않았죠. `entries.sort()`는 error 없이 통과하고 나중에 `console.log()`에서 실패했어요.

문자열이 아닌 값이 진단 배열에 들어가는지만 확인해서는 두 crash를 모두 놓쳤어요. 목록을 만들고 출력하는 지점을 빠짐없이 검증하려면 경로마다 error를 내는 값을 따로 넣어야 해요.

```js
// 동률 비교 함수를 강제로 실행해요
const tied = [
  { key: "cluster-a", session: { toString: null } },
  { key: "cluster-a", session: "unknown" },
];
tied.sort(
  (a, b) =>
    a.key.localeCompare(b.key) ||
    sessionLabel(a.session).localeCompare(sessionLabel(b.session)),
);

// 정렬 동률 없이 출력 경로로 넘어가요
const single = { key: "cluster-b", session: { toString: null } };
const line = `  - ${sessionLabel(single.session)} | ${single.key}`;
```

정렬 경로와 출력 경로에 회귀 test를 하나씩 추가한 뒤 한쪽 수정은 그대로 두고 다른 쪽 수정만 되돌려 봤어요. 각 지점이 깨질 때마다 자기 경로 test만 실패해서 한쪽 경로가 다른 쪽 test에 기대지 않는다는 걸 확인했어요.

## 상황별로 고르기

| 상황                                                        | 제가 고를 방법                                                       |
| ----------------------------------------------------------- | -------------------------------------------------------------------- |
| 검증하지 않은 JSON 값을 출력, 기록, 정렬하거나 key로 쓸 때  | `sessionLabel()`을 쓰되, 데이터에는 원래 값을 그대로 유지             |
| 신뢰할 수 없거나 중첩이 깊은 JSON을 진단이나 error로 보고할 때 | `JSON.stringify()`를 `try`/`catch`로 감싸고 `util.inspect()`로 대체  |
| schema가 이미 문자열임을 보장하는 값                        | `String()` 또는 template literal                                     |
| 원래 값의 type을 유지해야 하는 출력                         | 표시용 label 대신 항목 전체에 `JSON.stringify()` 적용                |
| `"7"`과 `7`을 구분해야 하는 label                           | 문자열에도 `JSON.stringify()`를 적용하거나 명시적인 type 표시 추가   |

진단 기능은 잘못된 데이터를 보고해야지 그 데이터 때문에 멈춰서는 안 돼요. 제 분석 도구에서는 항목에 원래 값을 남겨둔 채 label만 `JSON.stringify()`로 만들어 두 지점을 모두 고쳤어요. 두 test에 `{ toString: null }`을 넣어 앞으로도 놓치지 않게 했고요.

짧게 말해 검증하지 않은 JSON에서 나온 값은 type을 알 수 없어요. 평범한 `"toString"` key 하나만으로도 `String()`, template literal, `join()`, `localeCompare()`가 모두 깨져요. 이런 값을 정렬하거나 로그로 남길 때는 `toString()`을 절대 부르지 않는 helper를 거쳐 문자열로 바꾸세요.

## 참고 자료

- ECMAScript: [`ToPrimitive`](https://tc39.es/ecma262/multipage/abstract-operations.html#sec-toprimitive)와 [`OrdinaryToPrimitive`](https://tc39.es/ecma262/multipage/abstract-operations.html#sec-ordinarytoprimitive)
- [MDN: String coercion](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/String#string_coercion)
- [MDN: `JSON.stringify()`](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/JSON/stringify): `undefined` 반환값, `BigInt`, 순환 참조 객체 규칙
- [Node.js: `util.inspect()`](https://nodejs.org/api/util.html#utilinspectobject-options)
