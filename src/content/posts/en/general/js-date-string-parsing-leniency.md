---
title: 'new Date() Accepts February 30: Strict Date Parsing in JavaScript'
description: 'new Date(string) turns February 30 into March 2 and rejects an id that starts with a valid date. What each kind of bad input does, a short strict parser, and two traps in Temporal.'
date: 2026-10-02T00:00:00.000Z
updated: '2026-12-25'
expanded: true
tags:
  - general
  - javascript
  - date-parsing
  - temporal
category: general
draft: false
lang: en
references:
  - url: 'https://tc39.es/ecma262/multipage/numbers-and-dates.html'
    title: 'ECMAScript: Numbers and Dates'
    type: official
  - url: 'https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Date/parse'
    title: 'MDN: Date.parse()'
    type: authoritative
  - url: 'https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Date'
    title: 'MDN: Date'
    type: authoritative
  - url: 'https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Date/UTC'
    title: 'MDN: Date.UTC()'
    type: authoritative
  - url: 'https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Temporal/PlainDate/from'
    title: 'MDN: Temporal.PlainDate.from()'
    type: authoritative
source_content_hash: 160ef7481b2db9201f452e691389c165cd4631438fd6f59e67df09e89cd87e15
---

A log analyzer of mine needed the date of each session to decide whether the
session fell inside a 60-day window. The session ids start with that date, for
example `2026-10-02-c33530fe-wrap`, so the code passed the whole id to
`new Date()` and skipped every result that was `NaN`.

It skipped 230 of 267 ids. The suffix made the string unreadable for the parser,
and the `NaN` check turned "I could not read this" into "outside the window".
There was no error, and the smaller total looked plausible. All of the tests
passed, because their fixtures used clean `YYYY-MM-DD` strings.

While fixing that, I found the opposite problem in the same call:
`new Date("2026-09-31")` returned October 1. The parser rejected dates I needed
and accepted dates that do not exist. This post shows what `new Date(string)`
does with bad input, a short strict parser, and where the new `Temporal` API
helps.

## What `new Date()` does with a bad date

I ran these on Node 26.15.1 and Bun 1.5.0 with the time zone set to
`Asia/Seoul` (UTC+9). Both gave the same results.

| Input                      | `new Date(input).toISOString()` | What happened                          |
| -------------------------- | ------------------------------- | -------------------------------------- |
| `2026-02-30`               | `2026-03-02T00:00:00.000Z`      | rolled over into March                 |
| `2026-09-31`               | `2026-10-01T00:00:00.000Z`      | rolled over into October               |
| `2026-02-32`               | Invalid Date                    | rejected                               |
| `2026-13-01`               | Invalid Date                    | rejected                               |
| `02/30/2026`               | `2026-03-01T15:00:00.000Z`      | rolled over, read as local time        |
| `2026-10-02-c33530fe-wrap` | Invalid Date                    | the date is there, but it was rejected |
| `2026-10-021`              | `2026-10-20T15:00:00.000Z`      | read as October 21, local time         |
| `item 7`                   | `2001-06-30T15:00:00.000Z`      | read as July 1, 2001, local time       |

(For the Invalid Date rows, `toISOString()` throws a `RangeError`. The table
shows what the `Date` object itself prints.)

The mix is what makes this easy to miss. Month 13 and day 32 are rejected, so a
quick test suggests that `Date` checks the calendar. In these two runtimes it
checks that the day is between 1 and 31, and February 30 passes that test.

## Why the results are so uneven

The [ECMAScript specification](https://tc39.es/ecma262/multipage/numbers-and-dates.html)
defines one interchange format for dates, based on ISO 8601. It also expects
`Date.parse()` to read back what `toString()` and `toUTCString()` print. For any
other string, an engine "may fall back to any implementation-specific heuristics
or implementation-specific date formats". That is where `item 7` becomes a day in
2001: the engine finds a number and guesses.

For the standard format, the specification says that strings that "contain
out-of-bounds format element values shall cause this function to return NaN."
Month 13 is out of bounds. February 30 is a harder case, because `02` and `30`
are each inside their own range and only the combination is impossible.

Engines do not agree on that case. The
[MDN page for `Date.parse()`](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Date/parse)
has a table of non-standard strings, for illustration only, in which
`2014-02-30` becomes March 2 in Chrome and Firefox and `NaN` in Safari. I have
not tested Safari myself, and Bun does not settle it: it is built on
JavaScriptCore, the engine in Safari, and it rolled the date over in my run. If
the table still holds, the same form input can be an error in one browser and a
wrong date in another.

The time zone also depends on the shape of the string. A date-only string such
as `2026-10-02` is read as UTC. Add a time without an offset,
`2026-10-02T00:00:00`, and it is read as local time, which in Seoul is
`2026-10-01T15:00:00.000Z`: the day before.

## A short strict parser

The approach is to cut out the part that looks like a date, parse only that, and
check that the result prints back as the same date:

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

Each step has one job:

- **The regular expression** takes the date from the front of the string, so a
  suffix such as `-c33530fe-wrap` no longer matters. The `(?!\d)` at the end
  means "not followed by another digit", which rejects `2026-10-021`.
- **The `T00:00:00Z` part** states the time zone in the string. A date-only
  string is already read as UTC, so this changes no result. It saves the next
  reader from having to remember that rule.
- **The `NaN` check** handles month 13 and day 32.
- **The round trip** handles February 30 on engines that roll it over, such as
  the ones in Node and Bun. The `Date` object holds March 2, its ISO string
  starts with `2026-03-02`, and that does not match the input. Where the engine
  returns `NaN` instead, the check before it has already rejected the value.

| Input                      | `parseDatePrefix(input)` |
| -------------------------- | ------------------------ |
| `2026-10-02-c33530fe-wrap` | 2026-10-02, midnight UTC |
| `2028-02-29`               | 2028-02-29, midnight UTC |
| `2026-02-29`               | `null`                   |
| `2026-02-30`               | `null`                   |
| `2026-10-021`              | `null`                   |
| `item 7`                   | `null`                   |

I compared it with a calendar written by hand (month lengths plus the leap-year
rule) on 638,022 generated strings, and the two agreed on every one.

The version I first shipped was longer. It built the date from numbers with
`Date.UTC(year, month - 1, day)` and compared the year, month and day it got
back. That works for modern dates, but
[`Date.UTC()`](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Date/UTC)
has its own rule for small years: "Values from 0 to 99 map to the years 1900 to
1999". Year 26 becomes 1926, so every real date before the year 100 was
rejected. Comparing the ISO string avoids that rule.

## Keep the rejected values visible

A better parser was only half of the fix. The code around it threw away whatever
it could not read, so the analyzer now also lists the ids it could not date.
Even a count is enough to make the problem visible:

```js
const ids = ["2026-10-02-c33530fe-wrap", "2026-02-30-aa11", "notes"];
const unreadable = ids.filter((id) => parseDatePrefix(id) === null);

if (unreadable.length > 0) {
  console.warn(`${unreadable.length} of ${ids.length} ids have no valid date`);
}
// 2 of 3 ids have no valid date
```

One line of output like this would have shown the 230 missing ids on the first
run. I also added ids with real suffixes to the tests, because the clean
fixtures were the reason nothing failed.

## Where Temporal helps, and two traps

`Temporal` is the new date and time API in JavaScript. It has a type for a
calendar date with no time or time zone, `Temporal.PlainDate`, and it rejects a
string with an impossible date:

```js
Temporal.PlainDate.from("2026-02-30"); // throws RangeError
```

MDN lists
[`Temporal.PlainDate.from()`](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Temporal/PlainDate/from)
as newly available across browsers since December 2026, so older browsers and
runtimes do not have it. I found two traps when I tried it on Node and Bun.

**An object is not checked the way a string is.** By default, an impossible day
is moved to the last day of the month:

```js
const parts = { year: 2026, month: 2, day: 30 };

Temporal.PlainDate.from(parts).toString(); // "2026-02-28"
Temporal.PlainDate.from(parts, { overflow: "reject" }); // throws RangeError
```

If your form has separate year, month and day fields, pass
`{ overflow: "reject" }`.

**You still have to cut the prefix with care.** Passing an id with a suffix
throws, so the date has to be cut out first. A plain `slice(0, 10)` turns the broken value
`2026-10-021` into `2026-10-02`, which is a valid date and the wrong one. The
regular expression with `(?!\d)` is still useful in front of `Temporal`.

## When to use which

| Situation                                              | What I would use                                               |
| ------------------------------------------------------ | -------------------------------------------------------------- |
| An id, file name or key that starts with `YYYY-MM-DD`  | `parseDatePrefix`                                              |
| A date a user typed, where February 30 must be an error | `parseDatePrefix`, or `Temporal.PlainDate` where it is available |
| A full timestamp with an offset                        | an ISO 8601 parser that keeps the offset, or a date library    |
| Free text or localized dates                           | a date library with an explicit format                         |

Neither function is a complete check for a form field, because both accept more
than a bare date. `parseDatePrefix` accepts a suffix by design, and
`Temporal.PlainDate.from()` accepts a full timestamp such as `2026-10-02T10:00`
and drops the time. Check first that the whole string matches
`/^\d{4}-\d{2}-\d{2}$/`.

`parseDatePrefix` also expects a string. `exec()` converts anything else first,
so an array that starts with a date is accepted, and an object that cannot be
converted throws a `TypeError`. If your ids come from untyped JSON, check
`typeof value === "string"` before the call.

The short version: **`new Date(string)` tells you that a string can be turned
into some date, not that the string was a valid date.** If the difference
matters, convert the result back and compare.

## References

- ECMAScript:
  [Date Time String Format](https://tc39.es/ecma262/multipage/numbers-and-dates.html#sec-date-time-string-format)
  and
  [`Date.parse`](https://tc39.es/ecma262/multipage/numbers-and-dates.html#sec-date.parse)
- [MDN: `Date.parse()`](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Date/parse),
  with the table of browser differences
- [MDN: `Date`](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Date),
  for the UTC and local time rules
- [MDN: `Date.UTC()`](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Date/UTC)
- [MDN: `Temporal.PlainDate.from()`](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Temporal/PlainDate/from)
