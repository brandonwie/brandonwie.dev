---
title: 'Crash-Testing an Atomic File Write: Kill the Process at the Rename, Then Prove It Died'
description: 'To test that a file save survives a crash, patch fs in a child process so it kills itself at an exact point. Then check the signal, because a fault that never fired looks like a pass.'
date: 2026-09-23T00:00:00.000Z
updated: '2026-12-25'
expanded: true
tags:
  - devops
  - testing
  - nodejs
  - file-system
category: devops
draft: false
lang: en
references:
  - url: 'https://man7.org/linux/man-pages/man7/signal.7.html'
    title: 'signal(7): Linux manual page'
    type: authoritative
  - url: 'https://man7.org/linux/man-pages/man2/rename.2.html'
    title: 'rename(2): Linux manual page'
    type: authoritative
  - url: 'https://nodejs.org/api/child_process.html#child_processspawnsynccommand-args-options'
    title: 'Node.js: child_process.spawnSync()'
    type: official
  - url: 'https://nodejs.org/api/cli.html'
    title: 'Node.js: command-line API'
    type: official
source_content_hash: 1d2d3acd6bb72f524fb885c0ee2a4a0d03ac18afd14d5c6ab94337a4a09d1fe5
---

The usual way to save a file safely is to write a temporary file, flush it, and
rename it over the real one. If the process dies at any point, the real file
should hold either the old content or the new content, and never half of each. I
had a writer that claimed this property, and I needed a test for the claim.

A normal test cannot check it. Calling `save()` and reading the file back
passes for the safe version and for a plain overwrite, because nothing dies in
between. Killing the process after a random delay does better, but it lands at a
different place each time and may land after the write has finished.

What worked was to patch `fs` in a child process so that it kills itself at an
exact point, and then to check two things: the file, and the fact that the
process died there. The second check turned out to matter as much as the first.
Everything below runs on Node 26.15.1 and Bun 1.5.0 on Linux, with no
dependencies.

## Two writers, one of them unsafe

`save.js` has a plain overwrite and the version with a rename:

```js
// save.js
const fs = require("node:fs");

function saveInPlace(file, text) {
  fs.writeFileSync(file, text);
}

function saveAtomic(file, text) {
  const temp = `${file}.${process.pid}.tmp`;
  const fd = fs.openSync(temp, "w");
  try {
    fs.writeFileSync(fd, text);
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
  fs.renameSync(temp, file);
}

module.exports = { saveInPlace, saveAtomic };
```

The second one depends on a guarantee from the operating system. The Linux
manual page for [`rename(2)`](https://man7.org/linux/man-pages/man2/rename.2.html)
says: "If newpath already exists, it will be atomically replaced, so that there
is no point at which another process attempting to access newpath will find it
missing."

I keep the unsafe writer in the test on purpose. If the test cannot catch
`saveInPlace`, a pass for `saveAtomic` means nothing.

## Why a mock that throws is not a crash

The first idea is to replace `fs.renameSync` with a function that throws. That
tests error handling, which is a different thing. When a call throws, JavaScript
keeps running: `finally` blocks close files, `catch` blocks clean up, and exit
handlers fire. A small script with a `finally` block and a `process.on("exit")`
handler shows the difference, on Node and on Bun:

| How the process stopped     | `finally` ran | exit handler ran |
| --------------------------- | ------------- | ---------------- |
| The mock threw an error     | yes           | yes              |
| The process killed itself with `SIGKILL` | no | no               |

A crash gives your code no chance to clean up, so the test has to take that
chance away too. `SIGKILL` does that. The
[`signal(7)`](https://man7.org/linux/man-pages/man7/signal.7.html) manual page
says that "The signals SIGKILL and SIGSTOP cannot be caught, blocked, or
ignored."

## Put the crash at an exact line

`fault.js` replaces methods on the shared `fs` object. An environment variable
selects where the process dies:

```js
// fault.js
const fs = require("node:fs");
const { FAULT } = process.env;

function die() {
  process.kill(process.pid, "SIGKILL");
  for (;;) {} // never return to the caller
}

if (FAULT === "torn-write") {
  fs.writeFileSync = (target, data) => {
    const fd = typeof target === "number" ? target : fs.openSync(target, "w");
    const bytes = Buffer.from(data);
    fs.writeSync(fd, bytes, 0, Math.floor(bytes.length / 2));
    die();
  };
}

if (FAULT === "before-rename" || FAULT === "after-rename") {
  const rename = fs.renameSync;
  fs.renameSync = (from, to) => {
    if (FAULT === "after-rename") rename(from, to);
    die();
  };
}
```

`torn-write` writes half of the bytes and dies, which simulates a process
stopped in the middle of a write. The other two die on either side of the
rename. The endless loop in `die()` makes sure that no more of the program runs
before the signal arrives.

The file has to load before the code under test. Node and Bun both accept
[`--require`](https://nodejs.org/api/cli.html#-require-module) for that. If the
code under test is a command-line tool whose arguments you do not control, an
environment variable carries the same option. For Node it is
`NODE_OPTIONS="--require /path/to/fault.js"`. Bun ignores that variable and reads
`BUN_OPTIONS` instead.

## Prove the process died before you read the file

The test starts a child process with the fault loaded, waits for it to end, and
returns what is left in the file:

```js
// crash.test.js
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const OLD = '{"version":1}';
const NEW = '{"version":2,"note":"longer than before"}';

function crash(writer, fault) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "crash-"));
  const file = path.join(dir, "state.json");
  fs.writeFileSync(file, OLD);

  const child = spawnSync(
    process.execPath,
    [
      "--require", path.join(__dirname, "fault.js"),
      "-e", `require(process.argv[1])[process.argv[2]](process.argv[3], process.argv[4])`,
      path.join(__dirname, "save.js"), writer, file, NEW,
    ],
    { env: { ...process.env, FAULT: fault }, encoding: "utf8", timeout: 10_000 },
  );

  assert.equal(
    child.signal,
    "SIGKILL",
    `the fault never fired: exit ${child.status} ${child.stderr}`,
  );
  const text = fs.readFileSync(file, "utf8");
  fs.rmSync(dir, { recursive: true });
  return text;
}
```

The assertion on `child.signal` comes before the file is read. Node's
[`child_process` documentation](https://nodejs.org/api/child_process.html#child_processspawnsynccommand-args-options)
describes that field as "The signal used to kill the subprocess, or null if the
subprocess did not terminate due to a signal." If the fault never fires, the
field is `null` and the test fails with a message that says so.

The timeout does not weaken this check. When `spawnSync` runs out of time, it
sends `SIGTERM` by default, so a child that hangs cannot be mistaken for one
that reached the fault.

A shell between the test and the program can hide the signal, though. With
`shell: true` and `dash` as `/bin/sh`, `child.signal` was `null` and
`child.status` was 137, which is 128 plus 9, the number of `SIGKILL`. Start the
program without a shell, or accept that status too.

With that helper, each crash point is one short test:

```js
test("control: an in-place write can be torn", () => {
  assert.equal(crash("saveInPlace", "torn-write"), NEW.slice(0, 20));
});
test("a torn temp file leaves the old content", () => {
  assert.equal(crash("saveAtomic", "torn-write"), OLD);
});
test("a crash just before the rename leaves the old content", () => {
  assert.equal(crash("saveAtomic", "before-rename"), OLD);
});
test("a crash just after the rename leaves the new content", () => {
  assert.equal(crash("saveAtomic", "after-rename"), NEW);
});
```

Run it with `node --test crash.test.js` or `bun test crash.test.js`. The four
tests finish in well under a second, and they give the same result every time
because nothing depends on timing.

The first test is the control. It passes when the unsafe writer leaves a broken
file, `{"version":2,"note":`, which shows that the test can see a torn write at
all.

## The false pass that the signal check catches

To see what happens when a fault misses, I wrote a version of `fault.js` that
patches only `fs.writeSync`. That looks reasonable, since a file write has to end
in a write call. But when the data is a string, as it is here,
`fs.writeFileSync` does not call the public `fs.writeSync` in Node or Bun, so the
patch never ran. (With a `Buffer`, Node does call it and Bun does not, which is
one more reason not to guess.)

| Writer        | Fault                    | `child.signal` | File afterwards   |
| ------------- | ------------------------ | -------------- | ----------------- |
| `saveInPlace` | torn `writeFileSync`     | `SIGKILL`      | half of the new   |
| `saveAtomic`  | torn `writeFileSync`     | `SIGKILL`      | old               |
| `saveAtomic`  | before the rename        | `SIGKILL`      | old               |
| `saveAtomic`  | after the rename         | `SIGKILL`      | new               |
| `saveInPlace` | `writeSync` only, missed | `null`         | new, and complete |

Look at the last row. A test that asks only "is the file old or new?" gives the
unsafe writer a pass, because the write finished normally and nothing crashed.
The signal is the only evidence that a crash took place.

The same thing can happen later, without anyone touching the test. If somebody
changes the writer to use another `fs` method, the old patch stops matching.
With the signal check, that change turns the test red.

## Limits of this method

- **It models a process crash, not a power cut.** After `SIGKILL`, the operating
  system is still running and still holds the written data in memory. These tests
  would pass without the `fsyncSync` call, so they say nothing about whether it
  is needed.
- **The torn write is simulated.** The patch decides to write half. It shows how
  the code around the write copes with a partial file, not how often a real
  system produces one.
- **The fault fires on the first matching call, whatever the file.** If the
  program writes a lock file or a log first, it dies there, the real file is
  still old, and an unsafe writer can pass. In a larger program, compare the path
  inside the patched function with the file under test, and call the original
  function for every other path.
- **`SIGKILL` says that the child was killed, not by whom.** An out-of-memory
  kill would look the same. In a test this small I accept that. In a larger one,
  the patch could write a marker to stderr right before it dies.
- **The patch must match the calls your code makes.** It reached code that uses
  `require` and ES modules that import from `node:fs`. It did not reach
  `node:fs/promises`, which needs its own patch.
- **The temporary file stays behind.** In the two cases where the process dies
  before the rename, no cleanup code runs. That is correct for a crash, and it
  means that a real program needs to remove old `.tmp` files when it starts.

## When to use it

I would use this for code that must keep a promise even if it stops halfway: an
atomic save, a queue that must not lose an entry, a migration step that has to
be safe to run again. For code that only has to report an error properly, a mock
that throws is simpler and tests the right thing.

Whatever you test this way, keep the unsafe control and the check on the signal.
Without them, a crash test that never crashed looks the same as a crash test
that passed.

I wrote about a related trap in
[Verification by Absence](/posts/verification-by-absence-footgun): an empty
result can mean that all is well, or that nothing was checked.

## References

- [`signal(7)`](https://man7.org/linux/man-pages/man7/signal.7.html): `SIGKILL`
  cannot be caught
- [`rename(2)`](https://man7.org/linux/man-pages/man2/rename.2.html): atomic
  replacement
- [Node.js: `child_process.spawnSync()`](https://nodejs.org/api/child_process.html#child_processspawnsynccommand-args-options):
  `signal`, `status` and `timeout`
- [Node.js: command-line API](https://nodejs.org/api/cli.html): `--require` and
  `NODE_OPTIONS`
