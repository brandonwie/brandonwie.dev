---
title: 'String() and Template Literals Throw on Untyped JSON Objects'
description: 'String(value), template literals, join(), and localeCompare() throw TypeError on JSON objects such as {"toString": null}. Why coercion fails, one label helper that avoids it, and where JSON.stringify breaks.'
date: 2026-10-02T00:00:00.000Z
updated: '2027-01-02'
expanded: true
tags:
  - general
  - javascript
  - type-coercion
  - json
category: general
draft: false
lang: en
references:
  - url: 'https://tc39.es/ecma262/multipage/abstract-operations.html#sec-toprimitive'
    title: 'ECMAScript: ToPrimitive'
    type: official
  - url: 'https://tc39.es/ecma262/multipage/abstract-operations.html#sec-ordinarytoprimitive'
    title: 'ECMAScript: OrdinaryToPrimitive'
    type: official
  - url: 'https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/String#string_coercion'
    title: 'MDN: String coercion'
    type: authoritative
  - url: 'https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/JSON/stringify'
    title: 'MDN: JSON.stringify()'
    type: authoritative
  - url: 'https://nodejs.org/api/util.html#utilinspectobject-options'
    title: 'Node.js: util.inspect()'
    type: official
source_content_hash: 87aea8ce7c3456bca9b193c78aca887545f991ef32f02209a2209bc65de97cee
---

In a [previous post on strict date parsing](/posts/js-date-string-parsing-leniency),
I changed a log analyzer of mine to list every session id it could not date
instead of dropping it silently. The log validator checked only that `sessions`
existed, so a non-string entry got past validation and reached the new report.

The reporting code sorted unresolved ids with
`String(a.session).localeCompare(String(b.session))` and printed each line with
a template literal. With `{"toString": null}` and `"unknown"` in the same group,
the sort threw `TypeError: Cannot convert object to primitive value`. When
`{"toString": null}` showed up by itself, the sort got past it and the print
line threw instead. The CLI exited 1 on a log that the earlier version had
finished with exit 0.

The first patch was meant to handle non-string ids, and the tests checked that
non-string values reached the diagnostics, but none of them passed an object
whose string conversion throws. A reviewer caught the crash with a fixture the
validator already accepted. Below I look at why JavaScript string coercion
throws on untyped JSON, the label helper I used to avoid it, and where
`JSON.stringify()` still breaks.

## Every coercion site throws on `{"toString": null}`

On Node v24.20.0, four common ways to turn a JSON value into text all throw the
same `TypeError` on `{"toString": null}`:

```js
const value = JSON.parse('{"toString": null}');

String(value);            // TypeError: Cannot convert object to primitive value
`${value}`;               // TypeError: Cannot convert object to primitive value
[value].join();           // TypeError: Cannot convert object to primitive value
"a".localeCompare(value); // TypeError: Cannot convert object to primitive value
```

`localeCompare()` is the easy one to miss. It converts its argument to a string
too, so a known string on the left does not protect the call when the right side
is untyped.

All four operations convert an object to a string through the ECMAScript
abstract operation
[`ToPrimitive`](https://tc39.es/ecma262/multipage/abstract-operations.html#sec-toprimitive)
with the `"string"` hint (also covered in the
[MDN string coercion guide](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/String#string_coercion)).
Plain objects from `JSON.parse()` have no `Symbol.toPrimitive` method, so the
engine falls through to
[`OrdinaryToPrimitive`](https://tc39.es/ecma262/multipage/abstract-operations.html#sec-ordinarytoprimitive).

With the `"string"` hint, `OrdinaryToPrimitive` looks up `toString` first and
`valueOf` second. If a property is callable, the engine calls it and returns the
first non-object result. JSON cannot hold functions, so an own `"toString"` key
in parsed JSON always holds data such as `null` or a string. That property
shadows `Object.prototype.toString` with a non-callable value, so the engine
skips it and calls `Object.prototype.valueOf()` instead, which returns the
object itself. Neither step produces a primitive, and `OrdinaryToPrimitive`
throws `TypeError`.

Plain objects without a `toString` key do not throw, but string coercion still
erases what they were. `String({ id: 1 })` produces `[object Object]` like any
other plain object, and `` `${["x"]}` `` produces `x`, the same text as the
string `"x"`. Different values end up printing and sorting the same way.

## One label helper for sorting and printing

Replacing every non-string with a fixed placeholder like `"[non-string]"` would
avoid the crash and the `[object Object]` output, but then the diagnostic hides
the bad value it is meant to show. Calling `JSON.stringify()` on non-strings
instead keeps real strings as they are and turns every other JSON value into
readable text without touching `toString()`.

In the fix, both sorting and printing go through one helper, and each entry
keeps its original value:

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

Each part of that one-liner has one job:

- `typeof value === "string"` leaves normal string ids alone, so output and sort
  order for valid strings do not change.
- [`JSON.stringify()`](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/JSON/stringify)
  reads own enumerable properties directly instead of calling `ToPrimitive` or
  `toString()`. Values from `JSON.parse()` come back as readable text that keeps
  their shape: `{"toString":null}`, `["x"]`, `7`, `null`.
- The outer `String()` catches `undefined`. JSON cannot hold `undefined`,
  functions, or symbols, and `JSON.stringify()` returns `undefined` rather than
  a string if it receives one (for instance, when a record omits `session`).
  Turning that into `"undefined"` means the `.localeCompare()` call after it
  always gets a string.

| Value                | `String(value)`   | `sessionLabel(value)` |
| -------------------- | ----------------- | --------------------- |
| `"2026-10-02-wrap"`  | `2026-10-02-wrap` | `2026-10-02-wrap`     |
| `{"toString": null}` | `TypeError`       | `{"toString":null}`   |
| `{"id": "s-1"}`      | `[object Object]` | `{"id":"s-1"}`        |
| `["x"]`              | `x`               | `["x"]`               |
| `7`                  | `7`               | `7`                   |

Keeping the raw value on the entry matters too. Callers that inspect the
diagnostics object still get the original non-string value instead of a
pre-flattened string.

On Node v24.20.0, sorting mixed JSON labels with `localeCompare()` gave the same
order with `LC_ALL` unset and under `C`, `C.UTF-8`, `en_US.UTF-8`,
`ko_KR.UTF-8`, and `POSIX`. Because the order held across all of those locales,
a test can pin it directly.

## Where `JSON.stringify()` still breaks

For typical `JSON.parse()` output, `JSON.stringify()` does not throw, except on
very deep input. With 100,000 nested arrays, `JSON.parse()` succeeded, and
`JSON.stringify()` then threw a `RangeError` on Bun 1.5.0. On Node 26.15.1,
plain `JSON.stringify()` handled the same array, while passing an indent
argument threw a `RangeError`.

`BigInt` values and cyclic objects throw `TypeError`. `JSON.parse()` produces
neither, so those errors only show up when you reuse the helper on objects built
in memory elsewhere in the program.

For untrusted input or shared diagnostic code, wrap `JSON.stringify()` in
`try`/`catch` and fall back to Node's
[`util.inspect()`](https://nodejs.org/api/util.html#utilinspectobject-options).
It returned text for the same 100,000-deep array on both Bun 1.5.0 and Node
26.15.1:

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

One quirk that does not throw is string-number collisions. `sessionLabel(7)` and
`sessionLabel("7")` both return `"7"`, because the JSON encoding of a number has
no quotes. If a caller has to tell `"7"` from `7`, add a type marker or pass
strings through `JSON.stringify()` too so they carry quotes.

## Why a single test missed the sort crash

The original sort comparator checked `a.key.localeCompare(b.key)` first and ran
the session tie-break only when two entries shared the same key. A fixture with
one `{"toString": null}` entry never hit the tie-break at all: it got past
`entries.sort()` without error and failed later at `console.log()`.

Checking only that non-string values reached the diagnostics array missed both
crashes. To cover every reporting site, each path needs a throwing value of its
own:

```js
// Forces the tie-break comparator
const tied = [
  { key: "cluster-a", session: { toString: null } },
  { key: "cluster-a", session: "unknown" },
];
tied.sort(
  (a, b) =>
    a.key.localeCompare(b.key) ||
    sessionLabel(a.session).localeCompare(sessionLabel(b.session)),
);

// Reaches the print path without a sort tie
const single = { key: "cluster-b", session: { toString: null } };
const line = `  - ${sessionLabel(single.session)} | ${single.key}`;
```

After adding one regression test for the sort path and one for the print path, I
backed out each fix by itself while leaving the other in place. Each test failed
when its own site broke, which showed neither path was borrowing coverage from
the other.

## When to use which

| Situation                                                          | What I would use                                                     |
| ------------------------------------------------------------------ | -------------------------------------------------------------------- |
| Printing, logging, sorting, or keying values from unvalidated JSON | `sessionLabel()`, keeping the raw value in the data                  |
| Diagnostics or errors reporting untrusted or deep JSON             | `try`/`catch` around `JSON.stringify()` with `util.inspect()` fallback |
| Values a schema already guarantees to be strings                   | `String()` or a template literal                                     |
| Output that must keep the original value types                     | `JSON.stringify()` on the whole record instead of a display label    |
| Labels that must distinguish `"7"` from `7`                        | `JSON.stringify()` on strings too, or an explicit type marker        |

A diagnostic is supposed to report bad data, not crash on it. Formatting labels
with `JSON.stringify()` while keeping the original value on the record fixed
both sites in my analyzer, and putting `{ toString: null }` into both tests
keeps them covered.

The short version: values from unvalidated JSON are untyped, and a plain
`"toString"` key breaks `String()`, template literals, `join()`, and
`localeCompare()`. If you sort or log those values, format them through a helper
that never calls `toString()`.

## References

- ECMAScript:
  [`ToPrimitive`](https://tc39.es/ecma262/multipage/abstract-operations.html#sec-toprimitive)
  and
  [`OrdinaryToPrimitive`](https://tc39.es/ecma262/multipage/abstract-operations.html#sec-ordinarytoprimitive)
- [MDN: String coercion](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/String#string_coercion)
- [MDN: `JSON.stringify()`](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/JSON/stringify),
  for `undefined` return values, `BigInt`, and cyclic objects
- [Node.js: `util.inspect()`](https://nodejs.org/api/util.html#utilinspectobject-options)
