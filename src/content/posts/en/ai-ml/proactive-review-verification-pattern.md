---
title: Verifying AI Code-Review Findings Before Applying Them
description: >-
  AI code-review agents flag problems that are not there. In one review, 2 of
  23 findings were caught as false positives at triage: one on a file outside
  the requested scope, and one that applied a rule about timezone-dependent Date
  objects to Date.now(), which returns a number. These are the checks that
  exposed them.
date: 2026-04-28T00:00:00.000Z
updated: "2026-12-10"
tags:
  - ai-ml
  - code-review
  - agents
  - pr-review
category: ai-ml
draft: false
lang: en
expanded: true
references:
  - url: 'https://docs.github.com/en/copilot/responsible-use/agents#7-limitations'
    title: 'Application card: GitHub Copilot Agents — 7. Limitations'
    type: official
  - url: 'https://code.claude.com/docs/en/code-review#how-reviews-work'
    title: Code Review — How reviews work (Claude Code docs)
    type: official
  - url: >-
      https://platform.claude.com/docs/en/build-with-claude/prompt-engineering/claude-prompting-best-practices#add-context-to-improve-performance
    title: Prompting best practices — Add context to improve performance
    type: official
  - url: >-
      https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Date/now
    title: Date.now() — MDN Web Docs
    type: authoritative
source_content_hash: 54a6efbf99da5b267671df1dd85739cc660512eb0bd22252853310fc88b93107
---

AI code-review agents read a diff and the project's rules, and they produce
findings at scale. Some of those findings describe a problem the code does not
have. When such a finding goes straight from the list to an applied fix, the
result is a code change that prevents no defect.

I saw this in a proactive review of one pull request. In my own tooling, a
proactive review is one I start on a change myself, as opposed to reacting to
comments that AI reviewers leave on a pull request. Three AI agents read the
change and produced 23 findings. Two of them (8.7%) were caught as false
positives at triage, the pass that decides whether each finding gets a fix. Two
more turned out invalid only after verification.

A false positive here means a finding that reports a defect the code does not
have. This post covers the two triage cases, the checks that exposed them, and
the false-positive signatures I keep in a checklist.

## The vendors document it too

I am not the only one to run into this. GitHub's application card for its
Copilot agents lists false positives among the limitations of Copilot code
review: it says the review "may highlight problems in reviewed code that do not
exist or are based on misunderstandings of the code", and it asks that comments
be reviewed before anyone acts on them
([GitHub Docs](https://docs.github.com/en/copilot/responsible-use/agents#7-limitations)).

The documentation for Claude Code's Code Review describes a pipeline in which
several agents look for issues, and then "a verification step checks the
candidate findings against the code and filters out false positives"
([Claude Code docs](https://code.claude.com/docs/en/code-review#how-reviews-work)).

Each document speaks only for its own product, but both treat a finding as
something to check before anyone acts on it. The step in this post sits on the
receiving side, between a list of findings and the fix.

## Two ways a finding goes wrong

The two false positives caught at triage in that review were of different
kinds.

### Scope mismatch

I had limited the review to production code. One agent flagged a unit-test file
anyway. The file was outside the scope I had asked for, so a fix there would
have been wasted work.

This kind is cheap to catch: comparing the file in the finding with the scope of
the request settles it before any deeper check.

### Rule extrapolation

The second case was subtler. The project had a rule against JavaScript `Date`
objects, written because a `Date` can show a different calendar day depending on
the timezone of the machine. An agent flagged a call to `Date.now()` as a
violation. The wording matched, since the line used `Date`, but the bug the rule
exists to prevent could not happen there.

I call this rule extrapolation: a broadly worded rule applied past the failure
it was written to prevent. The "fix" is a real code change with no defect
behind it.

## Why agents stretch a rule

In my reviews, the agents were good at signal generation: flagging code that
_might_ break a rule. They were weaker at rule interpretation: telling a rule's
surface wording apart from its intent.

In my experience, part of the reason is how project rules get written. Rules in
files such as `CLAUDE.md` or `DEVELOPMENT.md` are often written for human
readers who already know the context. These are the patterns I have seen:

- "NEVER use X" usually means "never use X in the form that causes the bug". An
  agent can read it as "any reference to X is forbidden".
- "Always Y" usually means "Y in the cases where the bug applies". An agent can
  apply Y everywhere.
- A rule with one example may cover a whole class of cases or only that one
  case, and the agents did not always pick the right reading.

Anthropic's prompting guide makes a related point about instructions in
general. Under "Add context to improve performance", it contrasts a bare
`NEVER use ellipses` with a version that gives the reason (a text-to-speech
engine cannot pronounce ellipses), and it says the model can generalize from
the explanation
([Claude docs](https://platform.claude.com/docs/en/build-with-claude/prompt-engineering/claude-prompting-best-practices#add-context-to-improve-performance)).
That guide is about prompts, not code review, so I read it as an analogy: a rule
that states the bug it prevents gives its reader, human or model, a way to tell
when the rule applies.

## The verification step

The step runs on each finding at medium severity or higher, before any fix. It
starts with scope and then asks three questions. The third corroborates the
first two and does not decide on its own.

```mermaid
flowchart TD
    F["Finding: file, severity, what, why, suggestion"] --> S{"File inside the requested scope?"}
    S -->|no| OUT["Skip: out of scope"]
    S -->|yes| C1["Check 1: what does the flagged value flow into?"]
    C1 --> C2["Check 2: what does the rule say, and which bug does it prevent?"]
    C2 --> C3["Check 3: does shipped code already use this pattern?"]
    C3 --> D{"What do the checks show?"}
    D -->|all support the finding| FIX["Fix"]
    D -->|any contradicts it| INV["Invalid: record why"]
    D -->|unclear| ASK["Ask before deciding"]
```

### Check 1: Follow the value

When an agent says "X violates rule Y", the first question is where X goes. Is
it used where the rule's failure can happen, or in a plain context where the
rule has nothing to say?

Here is a stand-in for the flagged code, written for this post. Like the real
line, it stores `Date.now()` in a variable and never turns the value into a
`Date`:

```js
// elapsed.mjs: the kind of line the agent flagged under the "no Date" rule
const startedAt = Date.now();

await buildReport();

const elapsedMs = Date.now() - startedAt;
console.log(`report built in ${elapsedMs} ms`);

async function buildReport() {
	await new Promise((resolve) => setTimeout(resolve, 20));
}
```

`node elapsed.mjs` prints a line such as `report built in 20 ms`. `Date.now()`
is a static method that returns a number: the milliseconds elapsed since the
epoch, which is midnight at the start of January 1, 1970, UTC
([MDN](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Date/now)).
MDN's own example uses it the same way, to measure elapsed time. This code
creates no `Date` object and formats nothing as a calendar day.

### Check 2: Re-read the rule and the bug it prevents

Next, read the rule's source text again, not the agent's summary of it. Most
rules have three parts:

- the **stated rule**, the broad wording ("never use X");
- the **bug it prevents**, the specific failure;
- **examples**, often bad and good pairs that show the surface form.

Here is an example rule of that shape, also written for this post:

```markdown
## Dates

Never use `Date`. A `Date` formats in the local timezone of the process that
runs it, so the same value can show a different calendar day on a laptop and on
a server. Format calendar days with the shared date helper.
```

The bug that rule describes is easy to reproduce:

```bash
TZ=America/Los_Angeles node -e 'console.log(new Date("2026-03-01").toLocaleDateString("en-US"))'
# 2/28/2026
TZ=Asia/Seoul node -e 'console.log(new Date("2026-03-01").toLocaleDateString("en-US"))'
# 3/1/2026
```

The same line prints two different days, and only the `TZ` the process runs
with changed. That is the failure the rule exists to prevent. The flagged code
builds no `Date` and prints no day, so it cannot show that failure. When the
flagged code cannot show the bug, the rule does not apply to it, even if the
wording matches.

### Check 3: Look for the pattern in shipped code

The last check searches the same module and its neighbors for the flagged
pattern:

```bash
git grep -n -F "Date.now()" -- src/
```

`-F` matches the text as a fixed string, so the dot is not a wildcard. In my
case, the same call already appeared in shipped code in the same module.

If the pattern is the established convention in code that was reviewed and
shipped, that is evidence the rule was understood not to apply there. It is not
proof, because shipped code can break a rule too, which is why this check
corroborates the first two instead of deciding alone. In my reviews it was also
the cheapest of the three.

## What the step costs

In my reviews, the verification step took about 30 seconds per finding. By my
estimate, a false-positive fix costs more. These figures are estimates, not
measurements:

| Cost             | False positive applied                              | False positive caught |
| ---------------- | --------------------------------------------------- | --------------------- |
| Code change      | 5-15 minutes per fix, plus tests                    | none                  |
| Review re-spin   | Possible, if the next round flags the fix again     | none                  |
| Context churn    | Later contributors may wonder why a pattern changed | none                  |
| Defect prevented | none                                                | none                  |

In the 23-finding review, the two false positives caught at triage would have
meant two wasted fix cycles. The two findings that turned out invalid after
verification would have added more.

## False-positive signatures

To triage faster, I keep a checklist of five recurring false-positive shapes.
Each one started from a real finding; the examples below are generic stand-ins.

| Signature                | Pattern                                                    | Example                                                                    |
| ------------------------ | ---------------------------------------------------------- | -------------------------------------------------------------------------- |
| Scope mismatch           | A finding on a file outside the review scope               | A unit-test file flagged when the review covered production code only      |
| Rule extrapolation       | Broad rule wording applied past its intent                 | `Date.now()` flagged under a "never use Date" rule                         |
| Already covered          | "Missing test" when a test exists in another form          | A case reported as untested although a broader test already asserts it     |
| Code path does not exist | "Should add X" where X is absent on purpose                | A request to test a step the code deliberately does not perform            |
| Architectural decision   | The agent does not see the document that explains a design | An intentional design reported as a bug; its design record was out of view |

When a finding matches one of these, it goes to the verification step instead of
straight to a fix.

## Where the step fits in my tooling

My own review tooling, part of my b3 repository, has two places for this step:

- In proactive review, agents review a change, and a triage phase picks fix,
  skip or defer for each finding and logs the reason. The checks belong before a
  finding is marked fix.
- In reactive triage, a second step classifies the comments that AI reviewers
  leave on a pull request (valid, invalid, good-to-have, controversial and a few
  more classes). The checks belong at that classification.

The workflow ends by writing down why a finding was invalid. The aim is that the
next review round, human or agent, sees the reasoning instead of raising the
same finding again. The reactive step already does this for one signature: it
checks new comments against the proactive review's record, which catches an
already-covered finding that a later AI reviewer raises after the proactive pass
shipped the fix.

## Trade-offs and limits

- Bulk apply is fast. Applying every finding in a list of 20 or more saves the
  most time, and it is the path most likely to ship a false-positive fix. A
  middle ground is to read at least the file and the "what" of each finding at
  medium severity or higher before a bulk apply.
- Confidence labels did not separate the cases. In my reviews, agents marked
  rule extrapolations as high confidence. The confidence seemed to reflect that
  the rule text matched, not that the rule applied.
- Check 3 gives evidence, not proof. A pattern can be established and still be a
  mistake.
- The three questions assume the finding cites a rule, so they fit rule-based
  findings. The scope check applies to every finding.
- The severity threshold has a cost. Running the step only at medium severity
  and above keeps it cheap but leaves low-severity findings unchecked.

## Takeaway

An AI review finding is a candidate until it survives a check against the code.
In the one review I counted, a scope comparison and three questions (where does
the value go, which bug does the rule prevent, does shipped code already do
this) kept two false positives out of the change.

## References

- [Application card: GitHub Copilot Agents, 7. Limitations](https://docs.github.com/en/copilot/responsible-use/agents#7-limitations)
- [Code Review: How reviews work (Claude Code docs)](https://code.claude.com/docs/en/code-review#how-reviews-work)
- [Prompting best practices: Add context to improve performance](https://platform.claude.com/docs/en/build-with-claude/prompt-engineering/claude-prompting-best-practices#add-context-to-improve-performance)
- [Date.now() (MDN Web Docs)](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Date/now)
