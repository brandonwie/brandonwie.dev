---
title: '`playwright install`은 살아 있는 설치 어디에도 적히지 않은 브라우저 build를 지워요'
description: >-
  `playwright install`은 실행될 때마다 자기 package 폴더를 공유 브라우저 cache에
  등록하고, 등록된 폴더 어디에서도 필요로 하지 않는 build를 모두 지워요. 폴더를
  지우는 것만으로는 공간이 비지 않아요.
date: 2026-12-10T00:00:00.000Z
updated: '2026-12-17'
tags:
  - devops
  - playwright
  - browser-cache
  - testing
  - transferable
category: devops
draft: false
lang: ko
source_lang: en
source_slug: playwright-install-removes-unlinked-browser-builds
source_updated: '2026-12-17'
translation_date: '2026-12-17'
---

한 project에서 `playwright install`을 실행했는데, 다른 project가 쓰던 build를 두고 `Removing unused browser at <dir>`가 찍힐 때가 있어요. 브라우저 test는 오래 남지 않는 폴더에서 도는 경우가 많아요. 자체 `playwright-core`를 가진 scratch 폴더나 `npx`가 자기 cache에 받아 둔 package, 곧 지워질 checkout 같은 곳이죠. 그런데 이 test가 띄우는 브라우저 build는 그 폴더 안에 있지 않아요. 사용자마다 하나씩 있는 공유 cache에 들어 있고, 그 안에서 어떤 build를 남길지는 Playwright가 자기 기준과 시점에 맞춰 정해요.

그 기준이 무엇인지 알아보려고 `playwright-core`의 registry 코드를 읽어 봤어요. 이 글에서는 무엇을 cached build의 사용자로 치는지, 정리(cleanup)가 언제 도는지, 그리고 이를 어떻게 확인하고 제어하는지 차례로 살펴볼게요.

## 문서가 말하는 것, 그리고 잘못 읽기 쉬운 두 가지

기본 설정에서 build는 Linux에서는 `~/.cache/ms-playwright`, macOS에서는 `~/Library/Caches/ms-playwright`, Windows에서는 `%USERPROFILE%\AppData\Local\ms-playwright`에 저장돼요. [Playwright 브라우저 문서](https://playwright.dev/docs/browsers)는 정리 동작을 한 문장으로 설명해요. Playwright는 자기 브라우저를 쓰는 client를 추적하고, 특정 버전을 필요로 하는 client가 더 이상 없으면 그 버전을 지운다는 내용이에요. 원문은 이래요. "no more clients that require a particular version of the browser, that version is deleted from the system."

이 문장만 봐서는 언제 지우는지, client가 무엇인지 알 수 없어요. 그래서 두 가지로 잘못 읽기 쉬워요.

- "N 버전을 설치하면 다른 버전의 build가 지워진다." 그렇지 않아요. 다른 버전의 package 폴더가 남아 있는 한 지워지지 않아요.
- "test 폴더를 지우면 그 폴더가 쓰던 브라우저 공간도 비워진다." 이것도 아니에요. 같은 cache를 쓰는 Playwright 중 어느 쪽에서든 다음 `install`을 실행하기 전까지 build는 그대로 남아요.

그래서 정리 동작은 양쪽으로 예상을 벗어나요. 어떤 도구가 아직 띄우던 build가 사라지기도 하고, 오래전에 없어진 폴더의 build가 disk 공간을 계속 차지하기도 해요. 한 project에서 설치하다가 다른 project가 쓰던 build를 두고 `Removing unused browser at <dir>`가 찍히기도 해요. 놀랄 만한 메시지지만 정상적인 흐름이에요. 그 build를 필요로 하던 package 폴더가 이미 없거나 읽을 수 없는 상태라는 뜻이니까요.

## client는 `.links` 안의 한 줄이에요

cache에는 `<cache>/.links`라는 숨김 폴더가 있어요. 이 안의 file 하나에는 `playwright-core` package 폴더 하나의 절대 경로가 들어 있고, file 이름은 그 경로의 SHA-1 hash예요. 이 폴더 목록이 client 등록부의 전부예요. 다른 건 client로 치지 않아요.

link를 쓰는 건 registry의 설치 단계예요. `playwright install`은 이 단계를 실행하지만 `npm install`은 실행하지 않아요. 배포된 package를 봐도 그래요. `npm view <pkg> scripts`로 확인해 보면 1.65.1과 1.65.2에서 `playwright`와 `playwright-core` 둘 다 install script가 없어요. 그래서 `npm install`만 실행한 폴더는 정리 과정에서 아예 보이지 않아요. 등록된 다른 설치가 마침 같은 build를 필요로 하는 동안에만 cached build를 띄울 수 있어요.

스스로 등록한 설치 없이, cache 안을 가리키는 `executablePath`로 cached build를 경로만 보고 띄우는 도구에도 같은 논리가 적용돼요. 코드로 판단하는 한 이런 도구도 client가 아니고, 그 build를 필요로 하는 마지막 설치가 사라지면 build도 함께 사라져요. **이 부분은 코드를 보고 추론한 것이고, 직접 실행해 보지는 않았어요.**

## `install`과 `uninstall`이 cache를 정리하는 순서

[v1.65.2 registry source](https://github.com/microsoft/playwright/blob/v1.65.2/packages/playwright-core/src/server/registry/index.ts)에서 순서를 따라가 보면 이래요. 줄 번호는 이 tag 기준이에요. npm package에 함께 들어 있는 번들 사본(`lib/coreBundle.js`)도 확인했어요.

1. 먼저 link를 써요. `install`은 cache 폴더에 lock을 걸고 `<cache>/.links/<sha1 of the package path>`를 써요. source 주석이 이 순서의 이유를 설명해요. "Create a link first, so that cache validation does not remove our own browsers." ([L955-L961](https://github.com/microsoft/playwright/blob/v1.65.2/packages/playwright-core/src/server/registry/index.ts#L955-L961))
2. 막지 않으면 이어서 정리해요. 같은 줄에서 `PLAYWRIGHT_SKIP_BROWSER_GC`가 설정돼 있지 않고 호출하는 쪽이 `gc: false`를 넘기지 않았다면 정리를 실행해요. `install --no-remove`가 바로 `gc: false`를 넘기는 경우예요.
3. link가 필요로 하는 build를 모아요. 정리 과정은 link를 하나씩 읽고, link가 가리키는 package 폴더에서 `browsers.json`을 불러와요. 이 file에는 해당 Playwright 버전이 쓰는 build 폴더 이름이 적혀 있어요. 폴더나 `browsers.json`을 읽을 수 없는 link는 깨진 link로 표시해요. ([L1199-L1264](https://github.com/microsoft/playwright/blob/v1.65.2/packages/playwright-core/src/server/registry/index.ts#L1199-L1264))
4. 후보를 추려요. cache 폴더 목록을 읽고, 이름이 알려진 브라우저 prefix로 시작하는 항목만 남겨요. `chromium-`, `chromium_headless_shell-`, `firefox-`, `webkit-`, `ffmpeg-` 같은 것들이에요. cache 안의 다른 폴더는 절대 건드리지 않아요.
5. 나머지를 지워요. 어떤 link도 가리키지 않는 후보를 하나씩 지우면서 `Removing unused browser at <dir>`를 log로 남기고, 마지막으로 깨진 link를 지워요.

`uninstall`은 자기 link(`--all`을 주면 모든 link)를 지운 다음 같은 정리 과정을 호출해요([L1029](https://github.com/microsoft/playwright/blob/v1.65.2/packages/playwright-core/src/server/registry/index.ts#L1029)).

아래 그림은 그 당황스러운 메시지가 나오는 상태예요. package B는 누군가 지운 scratch 폴더였는데, 다음 정리 전까지는 link가 cache에 그대로 남아 있어요.

```text
<cache>/
├── .links/
│   ├── <sha1 of A>   holds /work/project-a/node_modules/playwright-core
│   └── <sha1 of B>   holds /tmp/scratch/node_modules/playwright-core  (folder gone)
├── chromium-1255/    kept while A's browsers.json names it
└── firefox-1572/     deleted at the next install if only B named it
```

### 놓치기 쉬운 세 가지

- 필요한 build라도 marker file이 없으면 쓰지 않는 build로 쳐요. download가 끝나면 build 폴더에 `INSTALLATION_COMPLETE` file이 생겨요. 이 marker 규칙은 현재 build 전체에 적용되고, 예외는 오래된 Chromium, Firefox, WebKit revision뿐이에요. 중간에 끊긴 download는 다음 정리 때 지워져요.
- `PLAYWRIGHT_SKIP_BROWSER_GC`로는 `uninstall`을 막지 못해요. CLI의 uninstall handler가 registry를 호출하기 전에 환경에서 이 변수를 지우기 때문에, 결국 같은 정리가 그대로 실행돼요.
- 이 변수는 `false`와 `0`을 뺀, 비어 있지 않은 모든 값을 설정된 것으로 봐요. 그래서 `PLAYWRIGHT_SKIP_BROWSER_GC=false`로 두면 정리는 계속 켜져 있어요.

뒤의 두 가지는 위에서 link한 `index.ts`가 아니라 1.65.2 npm package의 `lib/coreBundle.js`에 있는 CLI와 환경 변수 helper 코드에서 확인한 내용이에요.

## 버려도 되는 cache로 직접 확인하기

정리 과정이 어떻게 판단하는지 보려고, 아래 script로 가짜 cache를 만들어요. `PLAYWRIGHT_BROWSERS_PATH`를 임시 폴더로 지정하기 때문에 실제 cache는 건드리지 않고, 브라우저도 내려받지 않아요. build 폴더는 이름만 맞춘 빈 폴더예요.

```bash
set -eu
DEMO="$(mktemp -d)"
export PLAYWRIGHT_BROWSERS_PATH="$DEMO/cache"   # keep the real cache out of it

# Two throwaway projects with their own playwright-core
for p in a c; do
  mkdir -p "$DEMO/$p"
  (cd "$DEMO/$p" && npm init -y >/dev/null && npm i playwright-core@1.65.2 >/dev/null)
done

A="$DEMO/a/node_modules/playwright-core"      # a folder that still exists
B="$DEMO/gone/node_modules/playwright-core"   # a folder that was deleted
CACHE="$PLAYWRIGHT_BROWSERS_PATH"

# Fake builds: names only, no real browsers
mkdir -p "$CACHE/.links" "$CACHE/chromium-1255" "$CACHE/firefox-1572" \
  "$CACHE/webkit-9999" "$CACHE/notes"
touch "$CACHE/chromium-1255/INSTALLATION_COMPLETE" \
  "$CACHE/webkit-9999/INSTALLATION_COMPLETE"

# Register A and B the way install does: file name = SHA-1 of the path
for p in "$A" "$B"; do
  printf %s "$p" > "$CACHE/.links/$(printf %s "$p" | sha1sum | cut -d' ' -f1)"
done
```

package A는 실제로 있고, 그 `browsers.json`에는 `chromium-1255`와 `firefox-1572`가 적혀 있어요. package B는 존재하지 않는 폴더를 가리키는 link예요. `chromium-1255`에는 marker file이 있고 `firefox-1572`에는 없어요. `webkit-9999`는 marker는 있지만 어떤 link도 가리키지 않고, `notes`는 아예 브라우저 폴더가 아니에요.

이제 두 번째 project에서 opt-out 변수를 설정한 채 `--list`와 `uninstall`을 차례로 실행해요.

```bash
cd "$DEMO/c"
npx playwright-core install --list
PLAYWRIGHT_SKIP_BROWSER_GC=1 npx playwright-core uninstall
ls -A "$CACHE" "$CACHE/.links"
```

출력은 아래와 같아요. 임시 경로는 `$DEMO`로 줄였고, npm이 따로 찍는 notice 줄은 뺐어요.

```text
Playwright version: 1.65.2
  Browsers:
    $DEMO/cache/chromium-1255
    $DEMO/cache/firefox-1572
  References:
    $DEMO/a/node_modules/playwright-core
Removing unused browser at $DEMO/cache/firefox-1572
Removing unused browser at $DEMO/cache/webkit-9999
Successfully uninstalled Playwright browsers for the current Playwright installation.
There are still 1 browsers left, used by other Playwright installations.
To uninstall Playwright browsers for all installations, re-run with --all flag.
$DEMO/cache:
chromium-1255
.links
notes

$DEMO/cache/.links:
6dceeed835ed2ccce65f1454e62065bf61fc345a
```

앞 절에서 본 규칙이 모두 드러나요.

| 항목 | 살아 있는 link가 가리키는지 | marker file | 결과 |
| --- | --- | --- | --- |
| `chromium-1255` | 예(A) | 있음 | 유지 |
| `firefox-1572` | 예(A) | 없음 | 삭제 |
| `webkit-9999` | 아니요 | 있음 | 삭제 |
| `notes` | 브라우저 prefix 아님 | 해당 없음 | 건드리지 않음 |
| B를 가리키는 link | 폴더 없음 | 해당 없음 | 삭제 |

눈에 띄는 점이 두 가지 더 있어요. `PLAYWRIGHT_SKIP_BROWSER_GC=1`로도 `uninstall`을 막지 못했어요. 그리고 project C는 자신을 한 번도 등록하지 않았는데도, C의 `uninstall`이 cache를 같이 쓰는 모든 쪽을 대신해 build를 정리했어요. `--list`는 곧이어 정리 과정이 지운 `firefox-1572`도 출력했어요. 목록은 이름이 적힌 폴더가 있는지만 확인하고 marker는 보지 않기 때문이에요.

script는 Linux 이름인 `sha1sum`을 써요. macOS에서는 `shasum -a 1`을 쓰면 같은 hash가 나와요.

## 실제 cache 확인하기

실제 cache에 무엇이 들어 있는지는 두 명령어면 확인돼요.

```bash
# Builds that registered installs name and that exist, grouped by version
npx playwright install --list

# The raw registry: one file per package folder (Linux default path)
for f in ~/.cache/ms-playwright/.links/*; do cat "$f"; echo; done
```

`--list`는 link를 읽어 결과를 출력할 뿐 정리는 실행하지 않아요. `--dry-run`은 build마다 설치 위치와 download URL을 출력하는데, 이쪽도 정리는 실행하지 않아요. 두 flag를 함께 쓰면 CLI가 거부해요.

## 정리를 끄거나 build를 따로 두기

아직 필요한 것을 정리 과정이 지우려 한다면, 실행할 때마다 거는 스위치를 쓰거나 cache를 따로 두는 방법이 있어요. 아래 명령어는 하나하나 브라우저를 내려받기 때문에 실제 cache에서 실행해 보지는 않았어요. 문서와 앞에서 본 코드를 근거로 정리한 내용이에요.

```bash
# Keep unused builds during this install
PLAYWRIGHT_SKIP_BROWSER_GC=1 npx playwright install chromium
npx playwright install --no-remove chromium

# A cache of its own: the cleanup sees only installs that share this cache.
# Set the same variable when the tests run.
PLAYWRIGHT_BROWSERS_PATH="$PWD/.browsers" npx playwright install chromium

# Hermetic: builds go to node_modules/playwright-core/.local-browsers and
# are deleted together with the package folder
PLAYWRIGHT_BROWSERS_PATH=0 npx playwright install chromium
```

`PLAYWRIGHT_BROWSERS_PATH`는 build 폴더와 그 `.links` 폴더를 함께 정하고, 실행 코드도 같은 변수를 읽어 실행 file을 찾아요. 상대 경로 값은 `INIT_CWD`나 현재 폴더를 기준으로 풀리기 때문에 절대 경로를 쓰는 편이 안전해요.

cache를 따로 두면 disk 공간을 더 쓰는 대신 격리를 얻어요. project마다 build를 따로 내려받고, 다른 project에서 설치해도 이 build는 지워지지 않아요. hermetic 설정인 `0` 값은 한 걸음 더 나아가요. build가 package 폴더 안에 들어가기 때문에, 폴더를 지우면 정말로 공간이 비어요.

## 확인한 것과 확인하지 않은 것

- 버전: 코드는 `playwright-core` 1.65.2에서 읽었어요. install script가 없는지는 `playwright`와 `playwright-core`의 1.65.1, 1.65.2에서 확인했어요. 버려도 되는 cache 실험은 Linux, Node 26 환경에서 1.65.2로 실행했어요.
- Binding: Node만 확인했어요. Python, Java, .NET binding은 확인하지 않았어요.
- 실행하지 않고 추론한 것: `executablePath`만 쓰는 도구는 client가 아니라는 주장이에요.
- 변경 가능성: registry 내부 구현은 공개 API가 아니에요. 줄 번호와 marker 예외는 이후 release에서 바뀔 수 있어요.

## 마무리

cached 브라우저 build는 등록된 package 폴더 하나라도 필요로 하는 동안 남아 있어요. 설치를 실행하는 쪽이 어떤 버전인지는 상관없어요. 정리는 폴더를 지울 때가 아니라 `install`과 `uninstall` 안에서만 돌고, `playwright install`을 실행한 폴더만 등록된 것으로 쳐요.

이 구조를 알고 있으면 이런 상황에서 도움이 돼요.

- 전에는 build가 있었는데 `Executable doesn't exist at <path>`로 실행이 실패할 때.
- 설치가 `Removing unused browser at`을 출력했는데 누구의 build였는지 알고 싶을 때. 짐작하기 전에 `install --list`부터 실행해 보면 답이 나와요.
- 버려도 되는 test 폴더가 브라우저를 어디에 둘지 정할 때.
- disk 공간을 되찾고 싶을 때. 오래된 test 폴더를 지워도 그 build는 하나도 비워지지 않아요. 살아 있는 project에서 다음 `install`을 실행해야 비워져요.

`channel: 'chrome'`이나 `'msedge'`로 띄우는 정식 Chrome, Edge에는 해당하지 않아요. 두 브라우저는 이 cache가 아니라 시스템에 설치된 브라우저를 쓰기 때문에, `PLAYWRIGHT_BROWSERS_PATH`를 바꿔도 위치가 그대로예요.

## 참고 자료

- [Playwright, Browsers: managing browser binaries](https://playwright.dev/docs/browsers): OS별 cache 위치, "no more clients" 문장, `PLAYWRIGHT_SKIP_BROWSER_GC`, `install --no-remove`, `PLAYWRIGHT_BROWSERS_PATH=0`.
- [playwright-core v1.65.2 registry source (`index.ts`)](https://github.com/microsoft/playwright/blob/v1.65.2/packages/playwright-core/src/server/registry/index.ts): link 쓰기와 정리 guard([L955-L961](https://github.com/microsoft/playwright/blob/v1.65.2/packages/playwright-core/src/server/registry/index.ts#L955-L961)), `uninstall`의 정리 호출([L1029](https://github.com/microsoft/playwright/blob/v1.65.2/packages/playwright-core/src/server/registry/index.ts#L1029)), link 순회와 오래된 build 삭제([L1199-L1264](https://github.com/microsoft/playwright/blob/v1.65.2/packages/playwright-core/src/server/registry/index.ts#L1199-L1264)).
