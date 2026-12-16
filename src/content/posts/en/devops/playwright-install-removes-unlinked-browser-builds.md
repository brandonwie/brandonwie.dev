---
title: '`playwright install` Removes Browser Builds That No Live Install Names'
description: >-
  Each `playwright install` registers its package folder in the shared browser
  cache, then deletes every cached build that no registered folder needs.
  Deleting a folder frees nothing.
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
lang: en
expanded: true
references:
  - url: 'https://playwright.dev/docs/browsers'
    title: 'Playwright — Browsers: managing browser binaries'
    type: official
  - url: >-
      https://github.com/microsoft/playwright/blob/v1.65.2/packages/playwright-core/src/server/registry/index.ts
    title: 'playwright-core v1.65.2 registry: install() links, then cleans'
    type: official
source_content_hash: 9bcd949f388d0a382483d6fd40a343e8b38f841bb96f3ad2bb3ef5f8a248ce32
---

Browser tests often run from a folder that does not last: a scratch folder with its own `playwright-core`, a package that `npx` fetched into its cache, or a checkout that gets deleted. The browser builds those tests launch do not live in that folder. They live in one shared cache per user, and Playwright decides on its own schedule which builds in that cache to keep.

I read the registry code in `playwright-core` to find out what that schedule is. This post walks through what counts as a user of a cached build, when the cleanup runs, and how to see or control it.

## What the docs say, and the two readings it invites

By default the builds go to `~/.cache/ms-playwright` on Linux, `~/Library/Caches/ms-playwright` on macOS, and `%USERPROFILE%\AppData\Local\ms-playwright` on Windows. The [Playwright browsers page](https://playwright.dev/docs/browsers) describes the cleanup in one sentence: Playwright keeps track of the clients that use its browsers, and when there are "no more clients that require a particular version of the browser, that version is deleted from the system."

That sentence does not say when the deletion happens or what a client is. Two wrong readings follow easily:

- "An install of version N deletes the builds of other versions." It does not, as long as the other version's package folder still exists.
- "Deleting a test folder frees its browsers." It does not. The builds stay until the next `install` from any Playwright that uses the same cache.

So the cleanup surprises in both directions. Builds disappear that a tool still launched, and builds of long-gone folders keep their disk space. An install in one project can print `Removing unused browser at <dir>` for builds that another project used. That message looks alarming, but it is the normal path: the package folders that needed those builds are gone or unreadable.

## A client is a line in `.links`

The cache has a hidden folder, `<cache>/.links`. Each file in it holds the absolute path of one `playwright-core` package folder, and the file name is the SHA-1 hash of that path. That folder list is the whole registry of clients. Nothing else counts.

The registry's install step writes the link. `playwright install` runs that step; `npm install` does not. The published packages confirm it: `npm view <pkg> scripts` shows that in 1.65.1 and 1.65.2, neither `playwright` nor `playwright-core` has an install script. A folder that only ran `npm install` is invisible to the cleanup. It can launch a cached build only while some registered install happens to need the same build.

The same logic covers a tool that launches a cached build by path, through an `executablePath` that points into the cache, without a registered install of its own. As far as I can tell from the code, it is not a client either, and its build goes when the last install that needs it goes. **I inferred this from the code and did not run it.**

## How `install` and `uninstall` clean the cache

Here is the sequence in the [v1.65.2 registry source](https://github.com/microsoft/playwright/blob/v1.65.2/packages/playwright-core/src/server/registry/index.ts). The line numbers are from that tag; I also checked the bundled copy that ships in the npm package (`lib/coreBundle.js`).

1. Link first. `install` takes a lock on the cache folder and writes `<cache>/.links/<sha1 of the package path>`. The source comment explains the order: "Create a link first, so that cache validation does not remove our own browsers." ([L955-L961](https://github.com/microsoft/playwright/blob/v1.65.2/packages/playwright-core/src/server/registry/index.ts#L955-L961))
2. Then clean, unless told not to. The same lines run the cleanup unless `PLAYWRIGHT_SKIP_BROWSER_GC` is set or the caller passed `gc: false`, which is what `install --no-remove` does.
3. Collect what links need. The cleanup reads each link and loads `browsers.json` from the linked package folder. That file names the build folders this version of Playwright uses. A link whose folder or `browsers.json` cannot be read is marked broken. ([L1199-L1264](https://github.com/microsoft/playwright/blob/v1.65.2/packages/playwright-core/src/server/registry/index.ts#L1199-L1264))
4. List the candidates. It lists the cache folder and keeps only entries whose names start with a known browser prefix, such as `chromium-`, `chromium_headless_shell-`, `firefox-`, `webkit-` and `ffmpeg-`. Other folders in the cache are never touched.
5. Delete the rest. It deletes each candidate that no link names, logs `Removing unused browser at <dir>`, and then deletes the broken links.

`uninstall` removes its own link (or every link with `--all`) and then calls the same cleanup ([L1029](https://github.com/microsoft/playwright/blob/v1.65.2/packages/playwright-core/src/server/registry/index.ts#L1029)).

The picture below shows the state that produces the surprising message. Package B was a scratch folder that someone deleted; its link still sits in the cache until the next cleanup.

```text
<cache>/
├── .links/
│   ├── <sha1 of A>   holds /work/project-a/node_modules/playwright-core
│   └── <sha1 of B>   holds /tmp/scratch/node_modules/playwright-core  (folder gone)
├── chromium-1255/    kept while A's browsers.json names it
└── firefox-1572/     deleted at the next install if only B named it
```

### Three details that are easy to miss

- A needed build without its marker file counts as unused. A finished download writes an `INSTALLATION_COMPLETE` file into the build folder. The marker rule covers every current build; only old Chromium, Firefox and WebKit revisions are exempt. A half-finished download is removed at the next cleanup.
- `PLAYWRIGHT_SKIP_BROWSER_GC` does not protect against `uninstall`. The CLI's uninstall handler deletes the variable from the environment before it calls the registry, so the same cleanup runs anyway.
- The variable counts as set for any non-empty value except `false` and `0`, so `PLAYWRIGHT_SKIP_BROWSER_GC=false` keeps the cleanup on.

The last two come from the CLI and environment helpers in `lib/coreBundle.js` of the 1.65.2 npm package, not from the linked `index.ts`.

## Seeing it on a throwaway cache

To watch the cleanup decide, the script below builds a fake cache. It points `PLAYWRIGHT_BROWSERS_PATH` at a temporary folder, so the real cache is never touched, and it downloads no browsers. The build folders are empty directories with the right names.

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

Package A exists and its `browsers.json` names `chromium-1255` and `firefox-1572`. Package B is a link to a folder that does not exist. `chromium-1255` has its marker file; `firefox-1572` does not. `webkit-9999` has a marker but no link names it, and `notes` is not a browser folder at all.

Now run `--list` and then `uninstall` from the second project, with the opt-out variable set:

```bash
cd "$DEMO/c"
npx playwright-core install --list
PLAYWRIGHT_SKIP_BROWSER_GC=1 npx playwright-core uninstall
ls -A "$CACHE" "$CACHE/.links"
```

This is the output, with the temporary path shortened to `$DEMO` and npm's own notice lines removed:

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

Every rule from the previous section shows up:

| Entry | Named by a live link | Marker file | Result |
| --- | --- | --- | --- |
| `chromium-1255` | yes (A) | yes | kept |
| `firefox-1572` | yes (A) | no | removed |
| `webkit-9999` | no | yes | removed |
| `notes` | not a browser prefix | n/a | untouched |
| link to B | folder gone | n/a | removed |

Two more things stand out. `PLAYWRIGHT_SKIP_BROWSER_GC=1` did not stop `uninstall`. And project C never registered itself, yet its `uninstall` cleaned builds on behalf of everyone who shares the cache. `--list` also printed `firefox-1572` even though the cleanup then removed it: the listing checks only that a named folder exists, not the marker.

The script uses `sha1sum`, which is the Linux name. On macOS, `shasum -a 1` gives the same hash.

## Checking a real cache

Two commands show what a real cache holds:

```bash
# Builds that registered installs name and that exist, grouped by version
npx playwright install --list

# The raw registry: one file per package folder (Linux default path)
for f in ~/.cache/ms-playwright/.links/*; do cat "$f"; echo; done
```

`--list` only reads the links and prints the result; it runs no cleanup. `--dry-run` prints each build's install location and download URL and runs no cleanup either. The CLI refuses to combine the two flags.

## Opting out, or keeping builds apart

If a cleanup would remove something you still need, there are per-run switches and there is the option of a separate cache. I did not run these against a real cache, because each one downloads a browser; they come from the docs and the code above.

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

`PLAYWRIGHT_BROWSERS_PATH` sets both the build folder and its `.links` folder, and the launch code reads the same variable to find the executable. A relative value resolves against `INIT_CWD` or the current folder, so an absolute path is safer.

The separate-cache option trades disk space for isolation. Each project downloads its own builds, and no other project's install can delete them. The hermetic `0` value goes one step further: the builds live inside the package folder, so deleting the folder really does free them.

## What was checked, and what was not

- Versions: the code was read in `playwright-core` 1.65.2. The no-install-script check covered `playwright` and `playwright-core` at 1.65.1 and 1.65.2. The throwaway-cache run used 1.65.2 on Linux with Node 26.
- Bindings: Node only. The Python, Java and .NET bindings were not checked.
- Inferred, not run: the claim that an `executablePath`-only tool is not a client.
- Drift: registry internals are not a public API. The line numbers and the marker exemptions may change in later releases.

## Takeaway

A cached browser build stays as long as one registered package folder needs it, whatever version runs the install. The cleanup runs only inside `install` and `uninstall`, not when a folder is deleted, and only folders that ran `playwright install` count as registered.

This model helps in a few situations:

- A launch fails with `Executable doesn't exist at <path>` although the build was there earlier.
- An install prints `Removing unused browser at` and you want to know whose build it was. `install --list` answers that before you guess.
- You are choosing where a throwaway test folder keeps its browsers.
- You want disk back. Deleting old test folders frees none of their builds; the next `install` from a live project does.

It does not apply to branded Chrome or Edge launched through `channel: 'chrome'` or `'msedge'`. Those use the browser installed on the system, outside this cache, and `PLAYWRIGHT_BROWSERS_PATH` does not move them.

## References

- [Playwright, Browsers: managing browser binaries](https://playwright.dev/docs/browsers): cache locations per OS, the "no more clients" sentence, `PLAYWRIGHT_SKIP_BROWSER_GC`, `install --no-remove`, and `PLAYWRIGHT_BROWSERS_PATH=0`.
- [playwright-core v1.65.2 registry source (`index.ts`)](https://github.com/microsoft/playwright/blob/v1.65.2/packages/playwright-core/src/server/registry/index.ts): the link write and cleanup guard ([L955-L961](https://github.com/microsoft/playwright/blob/v1.65.2/packages/playwright-core/src/server/registry/index.ts#L955-L961)), the `uninstall` cleanup call ([L1029](https://github.com/microsoft/playwright/blob/v1.65.2/packages/playwright-core/src/server/registry/index.ts#L1029)), and the link traversal and stale-build deletion ([L1199-L1264](https://github.com/microsoft/playwright/blob/v1.65.2/packages/playwright-core/src/server/registry/index.ts#L1199-L1264)).
