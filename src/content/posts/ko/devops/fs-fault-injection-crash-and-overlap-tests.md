---
title: 'atomic file 저장을 crash로 test하기: rename 순간에 process를 죽이고, 정말 죽었는지 확인해요'
description: 'file 저장이 crash를 견디는지 확인하려면 자식 process의 fs를 patch해서 정해 둔 지점에서 스스로 죽게 만들면 돼요. 그다음 signal까지 확인해야 해요. 한 번도 터지지 않은 fault는 통과한 test와 똑같아 보이거든요.'
date: 2026-09-23T00:00:00.000Z
updated: '2026-12-25'
tags:
  - devops
  - testing
  - nodejs
  - file-system
category: devops
draft: false
lang: ko
source_lang: en
source_slug: fs-fault-injection-crash-and-overlap-tests
source_updated: '2026-12-25'
translation_date: '2026-12-25'
---

file을 안전하게 저장할 때는 보통 임시 file에 쓰고 flush한 뒤 원래 file 이름으로 rename해서 덮어써요. process가 중간에 언제 죽어도 원래 file에는 이전 내용이나 새 내용 중 하나가 온전히 남아야 하고, 반씩 섞이면 안 돼요. 제가 쓰던 저장 코드도 그렇게 동작한다고 되어 있었는데, 정말 그런지 확인할 test가 필요했어요.

평범한 test로는 확인할 수 없어요. `save()`를 부르고 file을 다시 읽는 test는 안전한 코드도, 그냥 덮어쓰는 코드도 통과시켜요. 중간에 죽는 일이 없으니까요. 무작위로 잠깐 기다렸다가 process를 죽이면 조금 낫지만, 멈추는 위치가 매번 달라지고 이미 다 쓴 뒤에 죽을 수도 있어요.

자식 process의 `fs`를 patch해서 정해 둔 지점에서 스스로 죽게 한 다음 두 가지를 확인하는 방법이 통했어요. 하나는 file 내용이고 다른 하나는 process가 바로 그 지점에서 죽었는지예요. 해 보니 두 번째 확인도 첫 번째만큼 중요했어요. 아래 코드는 모두 Linux의 Node 26.15.1과 Bun 1.5.0에서 의존성 없이 돌아가요.

## 저장 함수 두 개, 하나는 안전하지 않아요

`save.js`에는 그냥 덮어쓰는 함수와 rename을 쓰는 함수가 있어요.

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

두 번째 함수는 운영체제의 보장에 기대요. Linux의 [`rename(2)`](https://man7.org/linux/man-pages/man2/rename.2.html) 매뉴얼에는 이렇게 적혀 있어요. "If newpath already exists, it will be atomically replaced, so that there is no point at which another process attempting to access newpath will find it missing."

안전하지 않은 함수는 일부러 test에 남겨 뒀어요. test가 `saveInPlace`를 잡아내지 못하면 `saveAtomic`이 통과해도 아무 의미가 없어요.

## error를 던지는 mock은 crash가 아니에요

처음 떠오르는 방법은 `fs.renameSync`를 error를 던지는 함수로 바꾸는 거예요. 하지만 그건 error 처리를 확인하는 test예요. 호출이 error를 던져도 JavaScript는 계속 실행돼요. `finally` 블록이 file을 닫고 `catch` 블록이 뒷정리를 하며 exit handler도 호출돼요. `finally` 블록과 `process.on("exit")` handler를 넣은 짧은 script를 Node와 Bun에서 돌려 보면 차이가 보여요.

| process가 멈춘 방식               | `finally` 실행 | exit handler 실행 |
| --------------------------------- | -------------- | ----------------- |
| mock이 error를 던짐               | 예             | 예                |
| process가 `SIGKILL`로 스스로 죽음 | 아니요         | 아니요            |

crash가 나면 코드가 뒷정리할 틈이 없어요. 그러니 test도 그 틈을 없애야 해요. `SIGKILL`을 쓰면 돼요. [`signal(7)`](https://man7.org/linux/man-pages/man7/signal.7.html) 매뉴얼에는 "The signals SIGKILL and SIGSTOP cannot be caught, blocked, or ignored."라고 나와 있어요.

## 원하는 줄에서 crash를 내요

`fault.js`는 공유되는 `fs` 객체의 함수를 바꿔치기해요. 어디에서 죽을지는 환경 변수로 골라요.

```js
// fault.js
const fs = require("node:fs");
const { FAULT } = process.env;

function die() {
  process.kill(process.pid, "SIGKILL");
  for (;;) {} // 호출한 쪽으로 돌아가지 않아요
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

`torn-write`는 byte를 절반만 쓰고 죽어요. 한창 쓰던 중에 process가 멈춘 상황을 흉내 낸 거예요. 나머지 둘은 rename 바로 앞과 바로 뒤에서 죽어요. `die()`의 무한 반복문은 signal이 도착하기 전에 프로그램이 더 진행되지 않게 막아 줘요.

이 file은 확인하려는 코드보다 먼저 불러와야 해요. Node와 Bun 모두 [`--require`](https://nodejs.org/api/cli.html#-require-module) 옵션을 받아요. 확인할 대상이 인자를 바꿀 수 없는 명령줄 도구라면 같은 옵션을 환경 변수로 넘기면 돼요. Node에서는 `NODE_OPTIONS="--require /path/to/fault.js"`예요. Bun은 이 변수를 무시하고 `BUN_OPTIONS`를 읽어요.

## file을 읽기 전에 process가 죽었는지부터 확인해요

test는 fault를 불러온 자식 process를 띄우고 끝나기를 기다렸다가 file에 남은 내용을 돌려줘요.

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

`child.signal`을 확인하는 assertion이 file을 읽는 코드보다 앞에 있어요. Node의 [`child_process` 문서](https://nodejs.org/api/child_process.html#child_processspawnsynccommand-args-options)는 이 값을 "The signal used to kill the subprocess, or null if the subprocess did not terminate due to a signal."이라고 설명해요. fault가 터지지 않으면 이 값은 `null`이 되고, test는 그 사실을 알리는 메시지와 함께 실패해요.

timeout을 걸어도 이 확인은 여전히 유효해요. 시간이 다 되면 `spawnSync`는 기본으로 `SIGTERM`을 보내요. 그래서 멈춰 버린 자식 process를 fault에서 죽은 process로 착각할 일이 없어요.

다만 test와 프로그램 사이에 shell이 끼면 signal이 가려질 수 있어요. `/bin/sh`가 `dash`인 환경에서 `shell: true`로 실행했더니 `child.signal`은 `null`, `child.status`는 137이었어요. 128에 `SIGKILL`의 번호인 9를 더한 값이에요. shell 없이 실행하거나, 이 종료 코드도 함께 인정하면 돼요.

이 함수만 있으면 crash 지점마다 짧은 test 하나로 충분해요.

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

`node --test crash.test.js`나 `bun test crash.test.js`로 실행하세요. test 네 개가 1초도 안 걸려 끝나요. 타이밍에 기대는 부분이 없어서 결과도 매번 같아요.

첫 번째 test는 대조군이에요. 안전하지 않은 함수가 `{"version":2,"note":`처럼 깨진 file을 남겨야 통과해요. 이 test가 통과하면 쓰다 만 file을 잡아낼 수 있다는 게 확인돼요.

## signal을 확인해야 걸러지는 가짜 통과

fault가 빗나가면 어떻게 되는지 보려고 `fs.writeSync`만 patch한 `fault.js`를 따로 만들어 봤어요. file 쓰기는 결국 write 호출로 끝날 테니 그럴듯해 보여요. 하지만 이 예제처럼 데이터가 문자열이면 Node와 Bun의 `fs.writeFileSync`는 공개된 `fs.writeSync`를 부르지 않아요. 그래서 patch는 한 번도 실행되지 않았어요. (`Buffer`를 넘기면 Node는 `fs.writeSync`를 호출하고 Bun은 호출하지 않아요. 짐작에 맡기면 안 되는 이유가 하나 더 늘었죠.)

| 저장 함수     | fault                      | `child.signal` | 끝난 뒤의 file      |
| ------------- | -------------------------- | -------------- | ------------------- |
| `saveInPlace` | `writeFileSync`가 절반만 씀 | `SIGKILL`      | 새 내용의 절반      |
| `saveAtomic`  | `writeFileSync`가 절반만 씀 | `SIGKILL`      | 이전 내용           |
| `saveAtomic`  | rename 직전                | `SIGKILL`      | 이전 내용           |
| `saveAtomic`  | rename 직후                | `SIGKILL`      | 새 내용             |
| `saveInPlace` | `writeSync`만 patch, 빗나감 | `null`         | 새 내용 전체        |

마지막 줄을 보세요. "file이 이전 내용이나 새 내용 중 하나인가?"만 묻는 test라면 안전하지 않은 함수도 통과시켜요. 쓰기가 문제없이 끝났고 crash는 없었으니까요. crash가 났다는 증거는 signal뿐이에요.

아무도 test를 건드리지 않았는데 나중에 같은 일이 생길 수도 있어요. 누군가 저장 코드를 다른 `fs` 함수로 바꾸면 예전 patch는 더 이상 걸리지 않아요. signal을 확인하고 있다면 그때 test가 실패해요.

## 이 방법의 한계

- **process crash를 흉내 낼 뿐, 정전은 다루지 못해요.** `SIGKILL` 뒤에도 운영체제는 살아 있고, 쓴 데이터도 메모리에 그대로 있어요. `fsyncSync`를 빼도 이 test는 통과할 거예요. 그 호출이 필요한지는 알려 주지 못해요.
- **쓰다 만 file은 흉내 낸 결과예요.** 절반만 쓰기로 정한 건 patch예요. 쓰다 만 file에 주변 코드가 어떻게 대처하는지는 보여 주지만, 실제 시스템에서 이런 일이 얼마나 자주 생기는지는 알 수 없어요.
- **fault는 어떤 file이든 처음 걸리는 호출에서 터져요.** 프로그램이 lock file이나 log를 먼저 쓴다면 거기서 죽어요. 원래 file은 이전 내용 그대로라 안전하지 않은 코드도 통과할 수 있어요. 큰 프로그램이라면 patch한 함수 안에서 경로를 비교하고, test 대상 file이 아니면 원래 함수를 호출하게 하세요.
- **`SIGKILL`은 죽었다는 사실만 알려 줘요.** 누가 죽였는지는 몰라요. 메모리 부족으로 죽어도 똑같이 보여요. 이 정도로 작은 test라면 받아들일 만해요. 더 큰 test라면 patch가 죽기 직전에 stderr에 표시를 남기게 하면 돼요.
- **patch는 코드가 실제로 부르는 함수와 맞아야 해요.** `require`를 쓰는 코드와 `node:fs`에서 import하는 ES module에는 적용됐어요. `node:fs/promises`에는 적용되지 않아서 따로 patch해야 해요.
- **임시 file이 남아요.** rename 전에 죽는 두 경우에는 뒷정리 코드가 실행되지 않아요. crash라면 그게 맞아요. 대신 실제 프로그램은 시작할 때 오래된 `.tmp` file을 지워야 해요.

## 언제 쓰면 좋을까요

중간에 죽어도 약속을 지켜야 하는 코드라면 이 방법을 쓰겠어요. atomic 저장, 항목을 잃어버리면 안 되는 queue, 다시 실행해도 안전해야 하는 migration 단계가 그런 코드예요. error를 제대로 알리기만 하면 되는 코드라면 error를 던지는 mock이 더 간단하고, 확인하려는 대상과도 맞아요.

무엇을 확인하든 안전하지 않은 대조군과 signal 확인은 꼭 남겨 두세요. 둘이 없으면 한 번도 crash가 나지 않은 test와 crash를 견뎌 낸 test를 구분할 수 없어요.

비슷한 함정을 [부재에 기댄 검증](/ko/posts/verification-by-absence-footgun)에서도 다뤘어요. 결과가 비어 있으면 문제가 없다는 뜻일 수도 있고, 아무것도 확인하지 않았다는 뜻일 수도 있어요.

## 참고 자료

- [`signal(7)`](https://man7.org/linux/man-pages/man7/signal.7.html): `SIGKILL`은 가로챌 수 없음
- [`rename(2)`](https://man7.org/linux/man-pages/man2/rename.2.html): atomic 교체
- [Node.js: `child_process.spawnSync()`](https://nodejs.org/api/child_process.html#child_processspawnsynccommand-args-options): `signal`, `status`, `timeout`
- [Node.js: 명령줄 API](https://nodejs.org/api/cli.html): `--require`와 `NODE_OPTIONS`
