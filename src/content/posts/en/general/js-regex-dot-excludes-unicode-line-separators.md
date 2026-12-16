---
title: 'JavaScript Regex `.` Rejects U+2028 and U+2029, but `\s` Accepts Them'
description: >-
  Without the s flag, JavaScript's `.` excludes four line terminators,
  including U+2028 and U+2029, while `\s` matches all four. A line parser
  ending in `(.*)$` rejects such rows; `[^\r\n]*` fixes it.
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
lang: en
expanded: true
references:
  - url: 'https://tc39.es/ecma262/#sec-line-terminators'
    title: 'ECMAScript Language Specification: Line Terminators'
    type: official
  - url: >-
      https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Regular_expressions/Wildcard
    title: 'MDN: Wildcard (.) in regular expressions'
    type: authoritative
  - url: >-
      https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Regular_expressions/Character_class_escape
    title: 'MDN: Character class escape (\d, \s, \w)'
    type: authoritative
  - url: >-
      https://github.com/nodejs/node/blob/main/lib/internal/readline/interface.js
    title: 'Node.js source: readline line endings (lib/internal/readline/interface.js)'
    type: official
source_content_hash: 414231b3b57488e588c647d78a85efc3306208864b6b7ec3758464c93ba53f9f
---

A script in my own tooling read the macOS process table and parsed each row with a JavaScript regular expression. Its tests started failing with `unreadable process-table row` on hosts where some unrelated process had a raw U+2028 LINE SEPARATOR or U+2029 PARAGRAPH SEPARATOR in its command line. Those are characters most people never see.

The regex looked like a textbook line parser. It failed because `.` in JavaScript does not mean "anything except a newline." It means anything except four characters, and `\s` treats those same four characters as whitespace. Below I go through that asymmetry, the options for the last field, and why widening the regex alone was not enough when the parser fed a guard.

## The parser that failed

The script ran `ps`, split its output on `\n`, and matched each row:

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

`pid=` and `ppid=` print the two IDs with no header, and `args=` prints the full command line. The last capture, `(.*)$`, is meant to take the rest of the row. One row that did not match threw for the whole table, so one foreign process failed every caller that read it.

Two earlier guesses did not hold up. Rows with empty args never produced a rejection in 4,000 probe runs. Output past `maxBuffer` makes both Node and Bun report `ENOBUFS`, which the code already handled with a different message. The rows that actually failed had a raw U+2028 or U+2029 in their args.

## What `ps` prints

On macOS in a UTF-8 locale, `ps` printed those two characters raw, as the bytes `e2 80 a8` and `e2 80 a9`. Under `LC_ALL=C` it escaped them instead, the same way it escapes a tab (`\011`) or a newline (`\012`) in every locale. This is observed behaviour on the macOS host where the tests failed; I did not record the exact macOS version, and I have not checked it against the `ps` man page.

So the raw separator reached JavaScript intact. `split("\n")` left the row whole, since U+2028 is not `\n`. Then `(.*)$` could not reach the end of the row. `.` refused the separator, and `$` without the `m` flag only matches at the end of the input, so the regex had no way to finish.

## Four line terminators, two character classes

The ECMAScript specification lists four line terminator code points: LF (U+000A), CR (U+000D), U+2028 LINE SEPARATOR and U+2029 PARAGRAPH SEPARATOR. MDN's page on the wildcard puts the consequence plainly: "`.` matches any character except line terminators." Only the `s` (dotAll) flag changes that.

`\s` goes the other way. MDN describes it as matching "any whitespace or line terminator character," so all four are inside it. I ran each character against the relevant classes in Node 26.15.0:

| Character | `.` | `.` with `s` flag | `\s` | `[^\r\n]` |
| --------- | --- | ----------------- | ---- | --------- |
| LF        | no  | yes               | yes  | no        |
| CR        | no  | yes               | yes  | no        |
| U+2028    | no  | yes               | yes  | yes       |
| U+2029    | no  | yes               | yes  | yes       |

The usual mental model ("`.` matches everything but a newline") is close enough for LF and CR. It is wrong for the last two rows, and those two print like ordinary text, or like nothing at all.

In the row regex, this shows up directly: `\s+` between fields accepts a separator, while `.` in the last field rejects it:

```js
const OLD_ROW = /^\s*(\d+)\s+(\d+)\s+(.*)$/;

OLD_ROW.test("  412     1 /usr/bin/node server.js");        // true
OLD_ROW.test("  412     1\u2028/usr/bin/node server.js");  // true: \s+ took the separator
OLD_ROW.test("  412     1 /usr/bin/node --title=a\u2028b"); // false: . refused it
```

The same character passes in one position and fails in another, which makes the failure look random from the outside.

## Options for the last field

The fix weighed two ways to let the last field take the separator: the `s` flag and a `[^\r\n]*` class. The `m` flag is one more alternative that looks plausible. I tested all three in Node 26.15.0.

| Option | What it does | Trade-off |
| ------ | ------------ | --------- |
| `s` flag (`/.../s`) | `.` matches all four terminators | Also lets `\n` and `\r` into the last field. On two rows joined by `\n`, `(.*)$` swallows the second row. |
| `m` flag (`/.../m`) | `$` also matches before a line terminator | The row now matches, but `args` is silently cut at the separator: `--title=a` instead of `--title=a\u2028b`. |
| `[^\r\n]*` for the last field | Accepts everything `.` does, plus U+2028 and U+2029 | Changes only the rows that failed. |

The `m` flag is the worst of the three. It turns a loud failure into quiet truncation, which is harder to notice than the original bug.

## The fix: `[^\r\n]*`

`[^\r\n]` is `.` plus exactly U+2028 and U+2029. Rows the old regex accepted produce the same captures, and rows it rejected now parse with the full command line:

```js
const ROW = /^\s*(\d+)\s+(\d+)\s+([^\r\n]*)$/;

ROW.exec("  412     1 /usr/bin/node server.js")[3];
// "/usr/bin/node server.js"  (same as before)
ROW.exec("  412     1 /usr/bin/node --title=a\u2028b")[3];
// "/usr/bin/node --title=a\u2028b"  (the old regex returned null)
```

The class keeps the `\r` and `\n` exclusion on purpose. The input was already split on `\n`, so a stray CR is still a sign that something upstream went wrong, and the regex keeps rejecting it.

### Other tools print these characters raw too

I also checked Git 2.56.1 on Linux in a throwaway repository with a commit subject and a file name that each contained U+2028:

```bash
git log --format=%s | od -c | head -2
# 0000000   f   i   x   :       t   i   t   l   e       w   i   t   h 342
# 0000020 200 250   s   e   p   a   r   a   t   o   r  \n

git ls-files
# "note\342\200\250a.txt"

git -c core.quotePath=false ls-files | od -c | head -1
# 0000000   n   o   t   e 342 200 250   a   .   t   x   t  \n
```

`git log` passed the separator through raw (`342 200 250` is octal for `e2 80 a8`). `git ls-files` quoted the path by default and printed it raw with `core.quotePath=false`. In Node, the raw subject failed `/^(.*)$/` and passed `/^([^\r\n]*)$/`. JSON strings can hold the raw characters as well, which matters for the next section.

### The line reader can split first

Node's `readline` module also treats U+2028 and U+2029 as line endings; its source lists them next to `\n` and `\r`. That breaks JSON Lines (JSONL) files, because `JSON.parse` accepts both characters raw inside a string.

I first saw this in a Bun canary build (1.4.4-canary.1), where a counter reported a malformed JSONL record whose bytes parsed fine when split only on LF. Rerunning the probe for this post, two records whose strings each contained both separators came back as six lines from `readline` in both Node 26.15.0 and Bun 1.4.4.

For JSONL, splitting on LF alone keeps those strings intact. This reader decodes UTF-8 across chunk boundaries, holds the trailing fragment until the next chunk, and parses a final fragment that has no trailing LF:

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

`{ stream: true }` makes `TextDecoder` hold back an incomplete multibyte sequence instead of emitting a replacement character. `JSON.parse` ignores the trailing CR of a CRLF record because CR counts as JSON whitespace. I ran it in Node 26.15.0 and Bun 1.4.4 over a CRLF record carrying both separators, a record with a Korean string, and a final record without LF. The input was cut mid-character twice, once inside U+2028 and once inside a three-byte Hangul character, and fed again through a file stream with 7-byte chunks. All three records came back intact.

## When the parser feeds an allow/deny guard

In my case the reader fed a safety guard that decided whether a directory was still in use. Under the old code, a table with a separator row made the guard refuse by throwing. With the widened regex, the guard judged those rows instead, and `ps` escapes some bytes (a tab, for one) while path aliases such as `/tmp` and `/private/tmp` differ on macOS. Two review rounds found tables where the new verdict was looser than the old refusal.

What held up was to keep the old refusal for rows the old parser rejected. The reader marks those rows in a module-private `WeakSet`, and the guard throws the old error on any marked row before doing anything else:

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

The `WeakSet` only holds row objects the parser created, so a caller's own list cannot trigger or fake the mark through a field. A stub harness compared the old and new verdicts over every string of length 1 to 6 from a 10-character alphabet (1,111,110 tables) and found no differences.

To test separator rows, I replaced `spawnSync` with a stub that returns raw `ps` text and wrote the separators as `\u2028` escapes inside a `.js` file. Starting a real child process with U+2028 in its argv puts that row in every other reader's process table on the same machine, including concurrent test runs. An escape typed inline in a shell command or a `node -e` argument can also reach argv as the raw character.

## Takeaways

- It bites when a JavaScript regex ends in `(.*)$` over line-oriented output from another program (`ps`, `lsof`, logs, `git log`), or when the last field holds free text from users or other processes.
- I changed the last field to `[^\r\n]*`. It widens the match by exactly U+2028 and U+2029.
- I would not use the flags here: `s` lets real line breaks in, and `m` truncates silently.
- None of this applies to input known to be ASCII, input its producer already escapes (`ps` under `LC_ALL=C`), or deliberate multi-line matching, where `s` and `m` are the right tools.

The short version: in JavaScript, `.` stops at four characters, `\s` matches all four, and splitting on `\n` only removes one of them.

## References

- [ECMAScript Language Specification: Line Terminators](https://tc39.es/ecma262/#sec-line-terminators): lists the four line terminator code points, LF, CR, U+2028 and U+2029.
- [MDN: Wildcard (.) in regular expressions](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Regular_expressions/Wildcard): states that `.` matches any character except line terminators unless the `s` flag is set.
- [MDN: Character class escape (\d, \s, \w)](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Regular_expressions/Character_class_escape): states that `\s` matches any whitespace or line terminator character.
- [Node.js source: readline line endings (lib/internal/readline/interface.js)](https://github.com/nodejs/node/blob/main/lib/internal/readline/interface.js): the `lineEnding` pattern, which includes U+2028 and U+2029.
