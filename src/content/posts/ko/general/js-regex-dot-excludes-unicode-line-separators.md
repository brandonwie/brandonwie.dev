---
title: 'JavaScript 정규식의 `.`은 U+2028과 U+2029를 거부하지만 `\s`는 받아들여요'
description: >-
  s flag가 없으면 JavaScript의 `.`은 U+2028과 U+2029를 포함한 줄 종결 문자 네 개를
  제외하지만 `\s`는 네 문자 모두와 매칭돼요. `(.*)$`로 끝나는 행 parser는 이런 행을
  거부해요. `[^\r\n]*`로 바꾸면 해결돼요.
date: 2026-11-19T00:00:00.000Z
updated: '2026-12-17'
tags:
  - general
  - javascript
  - regex
  - macos
  - gotcha
  - transferable
category: general
draft: false
lang: ko
source_lang: en
source_slug: js-regex-dot-excludes-unicode-line-separators
source_updated: '2026-12-17'
translation_date: '2026-12-17'
---

제가 쓰는 도구 안의 script 하나는 macOS process table을 읽고 각 행을 JavaScript 정규식(regular expression)으로 parsing했어요. 그런데 일부 host에서 test가 `unreadable process-table row`로 실패하기 시작했어요. 그런 host에서는 전혀 상관없는 process 하나가 command line에 U+2028 LINE SEPARATOR나 U+2029 PARAGRAPH SEPARATOR를 raw로 담고 있었어요. 대부분의 사람은 볼 일이 거의 없는 문자예요.

정규식만 보면 교과서에 나올 법한 행 parser였어요. 실패한 이유는 JavaScript의 `.`이 "줄바꿈만 빼고 아무 문자나"라는 뜻이 아니기 때문이에요. 실제로는 네 문자를 뺀 나머지를 뜻해요. 그런데 `\s`는 바로 그 네 문자를 공백으로 취급해요. 아래에서 이 비대칭과 마지막 field를 다루는 선택지를 살펴볼게요. parser 결과를 guard가 받아 쓸 때 정규식만 넓혀서는 왜 부족했는지도 이어서 다뤄요.

## 실패한 parser

script는 `ps`를 실행하고 출력을 `\n`으로 나눈 뒤 각 행을 매칭했어요.

```js
const result = spawnSync("/bin/ps", ["-A", "-o", "pid=", "-o", "ppid=", "-o", "args="], {
  encoding: "utf8",
});
// failure checks on result omitted

const rows = result.stdout
  .split("\n")
  .filter((line) => line.trim())
  .map((line) => {
    const match = /^\s*(\d+)\s+(\d+)\s+(.*)$/.exec(line);
    if (!match) throw new Error("unreadable process-table row");
    return { pid: Number(match[1]), ppid: Number(match[2]), args: match[3] };
  });
```

`pid=`와 `ppid=`는 header 없이 두 ID를 출력하고 `args=`는 command line 전체를 출력해요. 마지막 capture인 `(.*)$`가 행의 나머지를 가져가도록 짠 구조예요. 매칭되지 않는 행이 하나만 있어도 table 전체에 대해 throw했어요. 그래서 낯선 process 하나 때문에 이 table을 읽는 모든 caller가 실패했어요.

처음에 세운 추측 두 개는 맞지 않았어요. args가 비어 있는 행은 4,000번 probe를 돌리는 동안 한 번도 거부되지 않았어요. 출력이 `maxBuffer`를 넘으면 Node와 Bun 모두 `ENOBUFS`를 보고하는데 이 경우는 code가 이미 다른 message로 처리하고 있었어요. 실제로 실패한 행에는 args 안에 raw U+2028이나 U+2029가 들어 있었어요.

## `ps`가 출력하는 것

UTF-8 locale의 macOS에서 `ps`는 이 두 문자를 `e2 80 a8`과 `e2 80 a9` byte 그대로 출력했어요. `LC_ALL=C`에서는 대신 escape했어요. tab(`\011`)이나 줄바꿈(`\012`)은 어느 locale에서든 escape하는데, 그것과 같은 방식이었어요. 이건 test가 실패한 macOS host에서 관찰한 동작이에요. 정확한 macOS 버전은 기록해 두지 않았고 `ps` man page와 대조해 보지도 않았어요.

raw separator는 그대로 JavaScript까지 넘어왔어요. U+2028은 `\n`이 아니니까 `split("\n")`은 행을 나누지 않았어요. 그다음 `(.*)$`는 행 끝까지 가지 못했어요. `.`은 separator를 거부했어요. `m` flag가 없는 `$`는 입력의 맨 끝에서만 매칭되니까 정규식이 매칭을 끝낼 방법이 없었던 거예요.

## 줄 종결 문자 네 개, 문자 class 두 개

ECMAScript 명세는 줄 종결 문자(line terminator) code point를 네 개로 정해 두었어요. LF(U+000A), CR(U+000D), U+2028 LINE SEPARATOR, U+2029 PARAGRAPH SEPARATOR예요. MDN의 wildcard 문서는 그 결과를 이렇게 분명히 적어요. "`.` matches any character except line terminators." 이 동작을 바꾸는 건 `s`(dotAll) flag뿐이에요.

`\s`는 반대예요. MDN은 `\s`가 "any whitespace or line terminator character"와 매칭된다고 설명하니까 네 문자가 모두 여기에 들어가요. Node 26.15.0에서 각 문자를 관련된 class에 하나씩 대 봤어요.

| 문자      | `.`  | `s` flag를 켠 `.` | `\s` | `[^\r\n]` |
| --------- | ------ | --------------------- | ------- | ------------ |
| LF        | 아니요 | 예                    | 예      | 아니요       |
| CR        | 아니요 | 예                    | 예      | 아니요       |
| U+2028    | 아니요 | 예                    | 예      | 예           |
| U+2029    | 아니요 | 예                    | 예      | 예           |

흔히 떠올리는 감각("`.`은 줄바꿈 말고 다 매칭된다")은 LF와 CR에는 거의 맞아요. 하지만 마지막 두 행에서는 틀려요. 게다가 이 두 문자는 화면에 평범한 글자처럼 보이거나 아예 아무것도 없는 것처럼 출력돼요.

행 정규식에서도 이 차이가 바로 드러나요. field 사이의 `\s+`는 separator를 받아들이는데 마지막 field의 `.`은 거부해요.

```js
const OLD_ROW = /^\s*(\d+)\s+(\d+)\s+(.*)$/;

OLD_ROW.test("  412     1 /usr/bin/node server.js");        // true
OLD_ROW.test("  412     1\u2028/usr/bin/node server.js");  // true: \s+ took the separator
OLD_ROW.test("  412     1 /usr/bin/node --title=a\u2028b"); // false: . refused it
```

같은 문자가 한 자리에서는 통과하고 다른 자리에서는 실패하니까 밖에서 보면 실패가 무작위로 일어나는 것처럼 보여요.

## 마지막 field의 선택지

수정할 때는 마지막 field가 separator를 받아들이게 하는 방법 두 가지를 저울질했어요. `s` flag와 `[^\r\n]*` class예요. 그럴듯해 보이는 대안으로 `m` flag도 있어요. 세 가지 모두 Node 26.15.0에서 확인했어요.

| 선택지 | 하는 일 | 대가 |
| ------ | ------- | ---- |
| `s` flag(`/.../s`) | `.`이 줄 종결 문자 네 개 모두와 매칭돼요 | `\n`과 `\r`도 마지막 field에 들어와요. `\n`으로 이어 붙인 두 행에서는 `(.*)$`가 두 번째 행까지 삼켜요. |
| `m` flag(`/.../m`) | `$`가 줄 종결 문자 앞에서도 매칭돼요 | 이제 행은 매칭되지만 `args`가 separator에서 소리 없이 잘려요. `--title=a\u2028b` 대신 `--title=a`가 남아요. |
| 마지막 field에 `[^\r\n]*` | `.`이 받는 문자 전부에 U+2028과 U+2029를 더해 받아들여요 | 실패하던 행만 달라져요. |

셋 중에서는 `m` flag가 가장 나빠요. 요란한 실패를 조용한 잘림으로 바꾸는데 이쪽이 원래 bug보다 알아차리기 더 어려워요.

## 해결: `[^\r\n]*`

`[^\r\n]`은 `.`에 정확히 U+2028과 U+2029만 더한 것과 같아요. 예전 정규식이 받아들이던 행은 capture 결과가 그대로고 거부하던 행은 이제 command line 전체와 함께 parsing돼요.

```js
const ROW = /^\s*(\d+)\s+(\d+)\s+([^\r\n]*)$/;

ROW.exec("  412     1 /usr/bin/node server.js")[3];
// "/usr/bin/node server.js"  (same as before)
ROW.exec("  412     1 /usr/bin/node --title=a\u2028b")[3];
// "/usr/bin/node --title=a\u2028b"  (the old regex returned null)
```

이 class는 일부러 `\r`과 `\n`을 계속 제외해요. 입력은 이미 `\n`으로 나뉘어 있으니 남아 있는 CR은 여전히 앞단 어딘가가 잘못됐다는 신호예요. 정규식이 이런 행을 계속 거부하는 이유예요.

### 다른 도구도 이 문자를 raw로 출력해요

Linux에서 Git 2.56.1도 확인해 봤어요. 버려도 되는 repository를 하나 만들고 commit 제목과 file 이름에 각각 U+2028을 넣었어요.

```bash
git log --format=%s | od -c | head -2
# 0000000   f   i   x   :       t   i   t   l   e       w   i   t   h 342
# 0000020 200 250   s   e   p   a   r   a   t   o   r  \n

git ls-files
# "note\342\200\250a.txt"

git -c core.quotePath=false ls-files | od -c | head -1
# 0000000   n   o   t   e 342 200 250   a   .   t   x   t  \n
```

`git log`는 separator를 raw 그대로 내보냈어요(`342 200 250`은 `e2 80 a8`을 8진수로 쓴 값이에요). `git ls-files`는 기본으로는 경로를 따옴표로 감쌌고 `core.quotePath=false`를 주면 raw로 출력했어요. Node에서 raw 제목은 `/^(.*)$/`에는 실패하고 `/^([^\r\n]*)$/`는 통과했어요. JSON 문자열도 이 문자를 raw로 담을 수 있는데 이 점이 다음 절에서 중요해져요.

### 줄을 읽는 쪽이 먼저 나눌 수도 있어요

Node의 `readline` module도 U+2028과 U+2029를 줄 끝으로 취급해요. source를 보면 두 문자가 `\n`, `\r`과 나란히 적혀 있어요. 이 동작 때문에 JSON Lines(JSONL) file이 깨져요. `JSON.parse`는 문자열 안에 든 두 문자를 raw 그대로 받아들이기 때문이에요.

이 문제는 Bun canary build(1.4.4-canary.1)에서 처음 봤어요. 집계 도구가 JSONL record 하나를 깨졌다고 보고했는데 같은 byte를 LF로만 나누면 문제없이 parsing됐어요. 이 글을 쓰면서 probe를 다시 돌려 보니 문자열마다 두 separator를 모두 담은 record 두 개가 Node 26.15.0과 Bun 1.4.4 모두에서 `readline`을 거쳐 여섯 줄로 나왔어요.

JSONL이라면 LF로만 나눠야 이런 문자열이 온전히 남아요. 아래 reader는 chunk 경계에 걸친 UTF-8도 제대로 decode해요. 끝에 남은 조각은 다음 chunk가 올 때까지 들고 있다가, 마지막에는 LF 없이 끝나는 조각까지 parsing해요.

```js
async function* readJsonl(chunks) {
  const decoder = new TextDecoder("utf-8");
  let pending = "";
  for await (const chunk of chunks) {
    pending += decoder.decode(chunk, { stream: true });
    let newline;
    while ((newline = pending.indexOf("\n")) !== -1) {
      const line = pending.slice(0, newline);
      pending = pending.slice(newline + 1);
      if (line.trim()) yield JSON.parse(line);
    }
  }
  pending += decoder.decode();
  if (pending.trim()) yield JSON.parse(pending);
}
```

`{ stream: true }`를 주면 `TextDecoder`는 완성되지 않은 multibyte sequence를 대체 문자로 내보내지 않고 붙잡아 둬요. CR은 JSON에서 공백으로 치니까 `JSON.parse`는 CRLF record 끝의 CR을 무시해요. 이 reader를 Node 26.15.0과 Bun 1.4.4에서 돌려 봤어요. 입력은 두 separator를 모두 담은 CRLF record, 한국어 문자열이 든 record, LF 없이 끝나는 마지막 record였어요. 입력을 문자 중간에서 두 번 잘랐는데 한 번은 U+2028 안이었고 한 번은 3 byte짜리 한글 문자 안이었어요. 그리고 같은 입력을 7 byte chunk로 file stream에 다시 흘려보냈어요. 세 record 모두 온전히 돌아왔어요.

## parser 결과를 허용/거부 guard가 쓸 때

제 경우에는 reader 결과를 안전 guard가 받아서 어떤 directory가 아직 쓰이고 있는지 판단했어요. 예전 code에서는 separator 행이 있는 table을 만나면 guard가 throw하면서 거부했어요. 정규식을 넓히자 guard가 그 행들을 직접 판단하게 됐어요. 문제는 `ps`가 일부 byte(tab 등)를 escape하고, macOS에서는 `/tmp`와 `/private/tmp` 같은 경로 alias가 서로 다르다는 점이었어요. 두 차례 review에서 새 판정이 예전의 거부보다 느슨해지는 table이 나왔어요.

결국 통한 방법은 예전 parser가 거부하던 행을 예전처럼 거부하는 것이었어요. reader는 그런 행을 module 안에서만 보이는 `WeakSet`에 표시해요. guard는 다른 일을 하기 전에 표시된 행이 있으면 예전 error를 throw해요.

```js
const OLD_ROW = /^\s*(\d+)\s+(\d+)\s+(.*)$/;
const rowsOldParserRejected = new WeakSet();

// inside the row mapper, after ROW matched:
if (!OLD_ROW.test(line)) rowsOldParserRejected.add(row);

function isPathInUse(dir, rows) {
  if (rows.some((row) => rowsOldParserRejected.has(row))) {
    throw new Error("unreadable process-table row");
  }
  return rows.some((row) => row.args.includes(dir)); // stand-in for the real checks
}
```

`WeakSet`에는 parser가 만든 행 object만 들어가니까 caller가 직접 만든 목록은 field 값으로 표시를 일으키거나 흉내 낼 수 없어요. stub harness로 10글자 alphabet에서 나올 수 있는 길이 1부터 6까지의 모든 문자열(1,111,110개 table)을 넣어 예전 판정과 새 판정을 비교했더니 차이가 하나도 없었어요.

separator 행을 test할 때는 `spawnSync`를 raw `ps` 출력을 돌려주는 stub으로 바꿨어요. separator는 `.js` file 안에 `\u2028` escape로 적었어요. argv에 U+2028을 넣은 진짜 child process를 띄우면 같은 기계에서 process table을 읽는 다른 모든 reader에 그 행이 나타나요. 동시에 돌고 있는 test도 예외가 아니에요. shell 명령이나 `node -e` 인자에 inline으로 적은 escape도 raw 문자가 되어 argv에 들어갈 수 있어요.

## 정리

- 다른 program이 줄 단위로 내보낸 출력(`ps`, `lsof`, log, `git log`)을 JavaScript 정규식이 `(.*)$`로 끝내며 읽을 때, 또는 마지막 field에 사용자나 다른 process가 넣은 자유 형식 글이 들어갈 때 문제가 생겨요.
- 저는 마지막 field를 `[^\r\n]*`로 바꿨어요. 매칭 범위가 정확히 U+2028과 U+2029만큼 넓어져요.
- 여기서는 flag를 쓰지 않을 거예요. `s`는 진짜 줄바꿈까지 들여보내고 `m`은 소리 없이 잘라 내요.
- ASCII라고 확인된 입력, 만드는 쪽에서 이미 escape한 입력(`LC_ALL=C`에서의 `ps`), 일부러 여러 줄을 매칭하는 경우에는 이 내용이 해당하지 않아요. 그런 경우에는 `s`와 `m`이 맞는 도구예요.

짧게 말하면 이래요. JavaScript에서 `.`은 네 문자 앞에서 멈추고, `\s`는 네 문자 모두와 매칭돼요. 그리고 `\n`으로 나누면 그중 하나만 사라져요.

## 참고 자료

- [ECMAScript Language Specification: Line Terminators](https://tc39.es/ecma262/#sec-line-terminators): 줄 종결 문자 code point 네 개(LF, CR, U+2028, U+2029)를 나열한 명세
- [MDN: Wildcard (.) in regular expressions](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Regular_expressions/Wildcard): `s` flag가 없으면 `.`이 줄 종결 문자를 뺀 모든 문자와 매칭된다고 설명하는 문서
- [MDN: Character class escape (\d, \s, \w)](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Regular_expressions/Character_class_escape): `\s`가 공백 문자와 줄 종결 문자 모두와 매칭된다고 설명하는 문서
- [Node.js source: readline line endings (lib/internal/readline/interface.js)](https://github.com/nodejs/node/blob/main/lib/internal/readline/interface.js): U+2028과 U+2029가 들어 있는 `lineEnding` pattern
