---
title: 'Verification by Absence: Zero Log Hits Is Not a Pass'
description: 'After a fix, zero matching log entries can mean the fix held or that no traffic reached the code path. A baseline query over the same window tells the two apart and gives the gate a third verdict, INCONCLUSIVE. The same trap hides in silent hooks, print-only checks and timeouts.'
date: 2026-05-13T00:00:00.000Z
updated: "2026-12-10"
tags:
  - general
  - devops
  - transferable
category: general
draft: false
lang: en
expanded: true
references:
  - url: 'https://git-scm.com/docs/git-push#Documentation/git-push.txt---no-verify'
    title: 'git-push documentation: --[no-]verify'
    type: official
  - url: >-
      https://sre.google/workbook/alerting-on-slos/#low-traffic-services-and-error-budget-alerting
    title: >-
      The Site Reliability Workbook: Alerting on SLOs, Low-Traffic Services and
      Error Budget Alerting
    type: authoritative
  - url: 'https://man7.org/linux/man-pages/man1/timeout.1.html'
    title: 'timeout(1), Linux manual page (GNU coreutils)'
    type: authoritative
  - url: 'https://en.wikipedia.org/wiki/Argument_from_ignorance'
    title: Argument from ignorance (Wikipedia)
    type: tertiary
source_content_hash: 6c0cdaa349afe2e21b6fb6f70ccf51e083f2b52857b2a16bc90e16aacb277972
---

One way to verify a fix for an intermittent bug is a verification gate with a rule like *if the bug does not recur within N hours of post-deploy traffic, close the issue*. The N hours pass, a log query for the bug's pattern returns zero hits, and the result looks clean.

Closing the issue at that point rests on an assumption the query cannot check. Zero hits has at least two readings, and the log alone does not say which one is true. This post covers the two readings, the baseline query I use to tell them apart, and the same mistake in places with no log query at all: a test suite nobody runs, a hook that printed nothing, a check script that only prints, and a wait that timed out.

## Two readings of zero hits

When the window closes with nothing found, the empty result can mean either of these:

1. **The fix held.** Traffic exercised the buggy code path, the fix engaged, and no user-visible failure surfaced.
2. **The path never ran.** No traffic reached the code path during the window. The fix could be completely broken and the query would still return zero hits.

Both produce the same empty result. Reading it as the first when it is really the second closes the gate on phantom evidence. The issue is marked resolved, and the failure comes back whenever traffic returns to that path.

I ran into this in crucio, one of my own projects, while verifying a retry helper around MinIO's `stat_object` call. The gate query returned zero entries, and so did the baseline traffic queries. The retry helper never had a chance to run during the window, so the clean gate result said nothing about whether it worked.

The general shape of this mistake has a name, the [argument from ignorance](https://en.wikipedia.org/wiki/Argument_from_ignorance), and the Wikipedia article on it is useful background. The gate version is narrower and more practical: what has to be true before an empty result counts as a pass?

## Asking whether the path ran at all

Before I treat a quiet log as a passed gate, I query **baseline activity** for the affected code path over the same window. There are three questions, from weakest to strongest:

1. **Did the relevant requests happen?** This means counting whatever drives the buggy path: HTTP requests, queue messages, cron job runs.
2. **Did the triggering shape happen?** A count is not enough when the bug needs a specific stimulus, such as the slow query, the large payload or the unauthorized user. Requests that never carry that shape exercise the path without exercising the bug.
3. **Did the pre-fix logs show the bug under similar traffic?** If the window before the deploy had N failures per K requests, and the window after has zero failures over at least K requests, that is positive evidence that the fix held.

Without at least one of these, I record the gate as INCONCLUSIVE, not PASSED.

The pre-fix comparison is the strongest evidence I know of, and as I reason it, the detail that matters is the same K. Zero failures over far fewer requests than before is smaller exposure, not a smaller failure rate. When the service logs each request, the first question costs one more query of the same kind as the bug query, as the script further down shows.

## Three verdicts, not two

The baseline turns the gate's two outcomes into three:

| Verdict | What happened | What it tells me |
| --- | --- | --- |
| PASS | The path was exercised; the bug had a chance to fire and did not | The fix held under real exposure |
| FAIL | The bug fired, even once at sufficient severity | The fix did not hold |
| INCONCLUSIVE | The bug did not fire, and I cannot tell whether the path was exercised | Nothing yet: it needs more exposure, not a close |

INCONCLUSIVE is not a weak PASS. It calls for a different next step: a longer window, synthetic traffic (requests generated on purpose rather than by users) that drives the path, or an honest record that the question is still open. In my view, a team that says *we don't know yet, and here is what we still need* builds trust, and a team that closes incidents on phantom evidence burns it.

## The baseline query as a script

Here is the pattern as a bash script for a post-deploy gate on `POST /api/v1/foo/finalize`, using `gcloud logging read` against Google Cloud Logging. `foo-api` is the service, `my-error-anchor` is a string unique to the bug's log line, and the two `<gate-…>` placeholders are the window's start and end timestamps, such as `2026-01-01T00:00:00Z`.

```bash
set -o pipefail

# 1. The bug-pattern query (what you'd run anyway)
bug_hits=$(gcloud logging read 'resource.labels.service_name=foo-api AND
  jsonPayload.message=~"my-error-anchor" AND
  timestamp>="<gate-start>" AND
  timestamp<="<gate-end>"' \
  --format='value(insertId)' | wc -l) \
  || { echo "ERROR — bug query failed"; exit 2; }

# 2. The baseline query (do not skip). No --limit: the count is the exposure.
baseline_hits=$(gcloud logging read 'resource.labels.service_name=foo-api AND
  httpRequest.requestUrl=~"foo/finalize" AND
  timestamp>="<gate-start>" AND
  timestamp<="<gate-end>"' \
  --format='value(insertId)' | wc -l) \
  || { echo "ERROR — baseline query failed"; exit 2; }

# Verdict logic: each verdict gets its own exit code (2 is ERROR, above)
if [ "$bug_hits" -gt 0 ]; then
  echo "FAIL — bug recurred"
  exit 1
elif [ "$baseline_hits" -gt 0 ]; then
  echo "PASS — path exercised, no bug"
  exit 0
else
  echo "INCONCLUSIVE — path not exercised"
  exit 3
fi
```

Each part is there for a reason:

- **`set -o pipefail` and the `||` branches.** Without them, a failed query (expired credentials, a malformed filter) prints no entries, `wc -l` counts zero lines and succeeds, and the error becomes a count of zero. If that happens to the bug query while the baseline query works, the script prints PASS: verification by absence inside the verification script. With `pipefail`, the failed query fails the assignment, and the script stops with an ERROR line and exit code 2.
- **No `--limit` on the baseline query.** The count is the exposure, so the query must not cap it.
- **Absolute timestamps instead of `--freshness`.** My post on [gcloud's `--freshness` flag](/posts/gcloud-logging-freshness-flag-semantics) explains why: it counts back from the moment the command runs, not from the deploy.
- **One exit code per verdict.** PASS exits 0, FAIL 1, ERROR 2 and INCONCLUSIVE 3, so a pipeline that acts on the exit code cannot take INCONCLUSIVE for PASS.

The script answers only the first of the three questions. Its PASS means the path received traffic and the bug pattern did not appear. The triggering shape and the pre-fix comparison need filters specific to the bug, and this sketch leaves them out.

## The same trap without a log query

The traffic case is about a window with no events. The same mistake shows up where there is no log window at all, and each form below has a cheap way out.

### A gate nobody runs

The stronger form is a gate that has never emitted a signal at all. A test suite with no CI behind it is exactly this. It has three states (passing, failing and never executed), and without CI all three look the same from outside. Nothing runs it, so there is no red build, no notification and no failing badge. What an observer sees is the same silence a green suite produces.

Documentation makes it worse. A reader inspecting the repository sees an assertion that *says* what it checks, and writes it down as a behaviour the system enforces. My takeaway: reading code shows what it claims to do, and running it shows what it does. A documentation pass over an unexecuted gate can faithfully record the intended behaviour and never discover that the gate has never once held.

The cheap disambiguation has the same shape as the baseline query: running the suite and reading its exit code. If it fails, the next question is how long it has been failing, and comparing the history of the test file with the history of the code it asserts against gives a rough answer (the paths are placeholders):

```bash
# How many commits has the test file seen?
git log --oneline -- tests/test_totals.py

# Has line 2 of the code under test ever changed? -L follows a line range.
git log -L 2,2:src/totals.py
```

A test whose file has one commit, asserting against a line that has never changed, has most likely never been green. It is *most likely* rather than certain, because the environment, the dependencies or the test data can change while both files stay the same.

As I see the ordering, adding CI on top of an unverified suite does not fix this; it only makes the red arrive faster. I would repair the instrument first and wire it up second.

### A hook that printed nothing

In b3, my own tooling repository, a claim that a `git push` had invoked nothing rested on one observation: the push's pre-push hook printed no output. The hook had been skipped, because the push carried `--no-verify`. That is a fact about the command, not about the silence.

*The hook printed nothing, so nothing ran* is the same absence-as-proof in different clothes. A claim that holds rests on the invocation instead. The command carried `--no-verify`, and the [git-push documentation](https://git-scm.com/docs/git-push#Documentation/git-push.txt---no-verify) says that with this flag "the hook is bypassed completely", so the pre-push hook did not run. That statement can be checked, and it is correctly narrow: it says nothing about any other subprocess the command spawned. What I took from it is to reason from what was run, not from what I failed to see.

### A check script that only prints

Also in b3, a canary script (a small check meant to show early that something works) listed what it saw and ended on an unconditional success line, so an empty transcript passed. A check whose last line always says success reports the same thing for a good run and for no run.

The fix is for the script to assert the positive evidence it expects (the exact commands, the refusals, the surviving state) and exit nonzero when any item is missing. Here is a minimal sketch; the three evidence lines are placeholders:

```bash
#!/usr/bin/env bash
# check-canary.sh <transcript>: pass only when every expected item is present.
transcript=${1-}
if [ ! -r "$transcript" ]; then
  echo "ERROR — cannot read '$transcript' (usage: check-canary.sh <transcript>)"
  exit 2
fi

# Placeholder evidence: the command, the refusal, the state that must survive.
expected=(
  'command: migrate --dry-run'
  'refused: drop table without --force'
  'state: schema version unchanged'
)

missing=0
for item in "${expected[@]}"; do
  if ! grep -qF -- "$item" "$transcript"; then
    echo "MISSING — $item"
    missing=$((missing + 1))
  fi
done

if [ "$missing" -gt 0 ]; then
  echo "FAIL — $missing expected item(s) missing"
  exit 1
fi
echo "PASS — all ${#expected[@]} expected items present"
```

Running a check like this against an empty input and a known-bad input shows whether its exit code can be trusted. This one exits 1 on an empty file, listing all three items as missing, and exits 1 on a transcript that holds only the first line. An unreadable path is an ERROR with exit code 2, not a FAIL.

### A wait that timed out

In the same b3 session, a watcher that hit its timeout was reported as a clean log. A bounded wait that expires has observed nothing. The rule I took from it: the timeout path gets its own message and its own exit code, and that code gets checked before anyone reports the condition as met.

A standard tool already works this way. The GNU coreutils [`timeout`](https://man7.org/linux/man-pages/man1/timeout.1.html) command exits with status 124 when the command it runs times out (unless `--preserve-status` is given), which keeps a timeout apart from the command's own exit status. A wait built on it can tell *found* from *timed out* from *failed*:

```bash
#!/usr/bin/env bash
# wait-for-marker.sh <logfile>: wait up to 60 s for a marker line.
log=${1-}
if [ ! -r "$log" ]; then
  echo "ERROR — cannot read '$log' (usage: wait-for-marker.sh <logfile>)"
  exit 2
fi

timeout 60 bash -c 'until grep -qF "migration complete" "$1"; do sleep 2; done' _ "$log"
status=$?

if [ "$status" -eq 124 ]; then
  echo "TIMEOUT — no marker within 60 s; nothing was observed"
  exit 3
elif [ "$status" -ne 0 ]; then
  echo "ERROR — the wait itself failed (status $status)"
  exit 2
fi
echo "OK — marker found"
```

## Where the silence hides

Side by side, the five cases share one structure: an empty observation, and a different place the claim has to rest.

| Situation | What the silence looks like | What the claim can rest on |
| --- | --- | --- |
| Post-deploy log window | Zero hits for the bug pattern | A baseline count of traffic on the path, ideally against the pre-fix rate |
| Test suite with no CI | No red build, no notification | Running the suite and reading its exit code |
| Hook that printed nothing | No hook output from `git push` | The invocation: `--no-verify` bypasses the pre-push hook |
| Check script that only prints | A success line on every run | Asserted positive evidence, with a nonzero exit when any is missing |
| Wait that timed out | Nothing found before the deadline | A distinct timeout exit code, checked before reporting |

## When I reach for this, and when I don't

The baseline check earns its cost in these situations:

- Closing post-deploy verification windows: a 24-hour gate, an N-week canary.
- Acceptance testing of fixes for intermittent bugs.
- Incident post-mortems where the fix is theoretical and there is no reproducer.
- Security patches for vulnerabilities that fire only under specific inputs. A quiet log means nothing if no attacker exercised the path.
- Writing a canary or acceptance script whose exit code someone else will act on.

It matters less in two cases:

- **Deterministic bug fixes** that always reproduce in a unit test. In my view the unit test is the verification for the code there, though it does not show that the fix was deployed.
- **Paths covered by synthetic monitoring** with a known stimulus on a known schedule. The synthetic check can serve as the baseline when it fires the bug's shape, once I have confirmed it ran.

## What makes it hard in practice

- **Time pressure.** *Gate window passed, no alerts, close it* is sometimes correct and sometimes premature, and time pressure can push toward the premature close. That is why I would rather build the baseline check into the gate procedure itself than count on remembering it.
- **Synthetics on the happy path.** Synthetic checks that exercise the happy path do not necessarily exercise the bug-triggering path. The synthetic has to fire the same shape the bug needs.
- **Low-volume systems.** A solo-author side project, an internal tool with a handful of users, an off-hours batch job: none of them guarantees enough traffic in a 24-hour window. The options are to extend the window, drive synthetic traffic, or accept INCONCLUSIVE. Google's [SRE Workbook](https://sre.google/workbook/alerting-on-slos/#low-traffic-services-and-error-budget-alerting) addresses the same lack of signal in its section on alerting for low-traffic services, and one of its suggestions there is to "Generate artificial traffic to compensate for the lack of signal from real users."

## Takeaway

An empty result describes what I observed, not what happened. Before silence counts as a pass, I want evidence that the thing under test had a chance to fail: traffic on the path, a suite that ran, an invocation that shows what ran, an asserted item, a wait that finished. Without that evidence, the honest verdict is INCONCLUSIVE.

The one line I keep: zero hits means *no signal* until a baseline shows the path ran.

## References

- [git-push documentation: `--[no-]verify`](https://git-scm.com/docs/git-push#Documentation/git-push.txt---no-verify)
- [The Site Reliability Workbook: Alerting on SLOs, Low-Traffic Services and Error Budget Alerting](https://sre.google/workbook/alerting-on-slos/#low-traffic-services-and-error-budget-alerting)
- [timeout(1), Linux manual page (GNU coreutils)](https://man7.org/linux/man-pages/man1/timeout.1.html)
- [Argument from ignorance (Wikipedia)](https://en.wikipedia.org/wiki/Argument_from_ignorance), background on the general fallacy
