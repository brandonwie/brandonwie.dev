---
title: A Worker Route in Front of a Pages Custom Domain Also Catches Its Certificate Check Path
description: >-
  A Worker route such as example.com/* also catches /.well-known/acme-challenge/*,
  where Pages validates its custom domain certificate. A route with no Worker
  for each host gives that path back.
date: 2026-12-04T00:00:00.000Z
updated: '2026-12-17'
tags:
  - devops
  - networking
  - cloudflare
  - migration
  - transferable
category: devops
draft: false
lang: en
expanded: true
references:
  - url: >-
      https://developers.cloudflare.com/workers/static-assets/migration-guides/migrate-from-pages/
    title: Migrate from Pages to Workers — Migrate a live custom domain
    type: official
  - url: 'https://developers.cloudflare.com/workers/configuration/routing/routes/'
    title: Workers Routes — matching rules
    type: official
  - url: 'https://developers.cloudflare.com/pages/configuration/debugging-pages/'
    title: Debugging Pages — Blocked HTTP validation
    type: official
source_content_hash: d636f367defc266a3992e7a5408184dc9177cbdc87056dde2ea4ae15cb59effe
---

I moved a small personal site from Cloudflare Pages to a Cloudflare Worker by adding zone routes in front of the live Pages custom domain. The site moved with no DNS change, and removing the routes would send traffic straight back to Pages. What I missed at first was that the same routes also caught `/.well-known/acme-challenge/*`, the path Pages uses to validate the certificate of that custom domain.

The fix is one route with no Worker for each host. The rest of this post explains why the routes catch that path, in which order to add and remove the fix, and how I checked it on the live host.

## The setup: a test step kept as production

Cloudflare's migration guide covers moving a live custom domain from Pages to Workers. Its optional second step adds a temporary Worker route that matches the custom domain, for example `example.com/*`, while the Pages custom domain is still active. The guide says: "At this stage, you can remove the route to return traffic to Pages."

The guide's end state is different. It deletes the Pages DNS record and custom domain and adds a Workers Custom Domain instead, and it warns: "Plan for a possible interruption between deleting the record and adding the Worker Custom Domain."

I kept the intermediate state as the production setup for a while:

| Piece | Role |
| --- | --- |
| Route `example.com/*` to the Worker | Serves the apex host from the Worker |
| Route `www.example.com/*` to the Worker | Serves the www host from the Worker |
| Pages project with both custom domains | Fallback: delete the routes and Pages answers again |

Routes are the reversible step. The Workers Custom Domain step changes DNS and can have a short gap, so it can wait until the Worker has run in production for a while.

## The problem: the route also covers the certificate path

A Pages custom domain keeps its own certificate, and Pages validates it over HTTP. The Pages debugging page puts it this way: "Pages uses HTTP validation and needs to hit an HTTP endpoint during validation." It then lists products that can get in the way, including a Worker, and says that in that case "validation cannot be completed".

A route like `example.com/*` matches every path on the host, including `/.well-known/acme-challenge/*`. So the Worker, not Pages, answers the validation request.

After the move, a probe of `https://example.com/.well-known/acme-challenge/x` on my site returned the Worker's 404 page. Nothing failed right away, and I never saw a failed validation or renewal. The failure is a prediction from Cloudflare's documentation: the next validation or renewal of the Pages certificate would have hit the Worker instead of Pages.

I found the problem in a review after the move. No check before the move caught it.

## The fix: a route with no Worker for each host

Workers routes can exist without a Worker attached. The routes page states: "A route can be specified without being associated with a Worker. This will act to negate any less specific patterns." It also says that when more than one pattern could match a request, "the most specific route pattern wins".

So I added one route with no Worker for each host, on the certificate path only. The route table becomes:

```text
example.com/.well-known/acme-challenge/*      -> no Worker
www.example.com/.well-known/acme-challenge/*  -> no Worker
example.com/*                                 -> site-worker
www.example.com/*                             -> site-worker
```

A request for `/.well-known/acme-challenge/<token>` matches both the Worker route and the more specific route with no Worker. The more specific route wins, it has no Worker, and the request goes on to the Pages custom domain. Every other path still goes to the Worker.

Both new patterns end in `*`. The routes page notes that matching considers the full URL including the query string, so a pattern that ends in a wildcard also covers a request with a query string.

## Ordering the writes

If the certificate path must never reach the Worker, the order of the writes matters:

1. For a rollout, create the routes with no Worker first, then the Worker routes.
2. For a rollback, delete the Worker routes first, then the routes with no Worker.

Either way, the catch-all Worker route never exists without its exception. In my case the Worker routes were already live when I added the exceptions, so the order applies to any later rebuild or rollback of the route set.

I ran the whole move as separate steps (turn off the Pages build, deploy the Worker, write the routes), and each step had a backup, a check and a rollback.

## Checking the route table

A script that reads the routes API has to handle one detail: a route with no Worker came back with `script: ""` rather than with no `script` field at all. I saw this myself and have not found it in Cloudflare's documentation. A check that only tests whether `script` is present would treat that route as one with a Worker.

This Node.js script takes the routes as a JSON array of objects with `pattern` and `script` fields and reports each Worker host that has no exception for the certificate path. It treats a missing script and an empty script the same way. It also checks each scheme on its own, because the routes page says: "If you include `http://` or `https://`, it will only match HTTP or HTTPS requests, respectively." Pages validates over HTTP:

```js
// check-acme-routes.mjs
// Usage: node check-acme-routes.mjs routes.json
// routes.json: an array of route objects with "pattern" and "script" fields.
import { readFileSync } from "node:fs";

const routes = JSON.parse(readFileSync(process.argv[2], "utf8"));

// A missing script and an empty script both mean "no Worker".
const hasWorker = (route) =>
  typeof route.script === "string" && route.script !== "";
// A pattern that starts with http:// or https:// matches only that scheme.
// A pattern with no scheme matches both.
const schemesOf = (pattern) => {
  const m = pattern.match(/^(https?):\/\//);
  return m ? [m[1]] : ["http", "https"];
};
// A wildcard host such as *example.com is not expanded, so its
// Worker route shows as MISSING even when each host has an exception.
const hostOf = (pattern) =>
  pattern.replace(/^https?:\/\//, "").split("/")[0];

// Collect "scheme://host" keys for each kind of route.
const keysOf = (list) =>
  new Set(
    list.flatMap((r) =>
      schemesOf(r.pattern).map((s) => `${s}://${hostOf(r.pattern)}`),
    ),
  );

const workerKeys = keysOf(
  routes.filter((r) => hasWorker(r) && r.pattern.endsWith("/*")),
);
const exemptKeys = keysOf(
  routes.filter(
    (r) =>
      !hasWorker(r) && r.pattern.endsWith("/.well-known/acme-challenge/*"),
  ),
);

// Each scheme that a Worker route catches needs its own exception.
// An https:// exception does not cover the http:// requests that
// Pages uses for validation.
for (const key of workerKeys) {
  const ok = exemptKeys.has(key);
  console.log(`${key}: ${ok ? "ok" : "MISSING no-Worker route for /.well-known/acme-challenge/*"}`);
  if (!ok) process.exitCode = 1;
}
```

I ran it with Node.js 26.15 on four sample route lists. With all four routes from the table above (one exception with `script: ""`, the other with no `script` field), it printed `ok` for both schemes of both hosts and exited with 0. With the www exception removed, it printed `MISSING` for `http://www.example.com` and `https://www.example.com` and exited with 1. A third list used `https://` patterns for two hosts with an exception on one only. It printed `ok` for that host, `MISSING` for the other, and exited with 1. A fourth list had the exception `https://example.com/.well-known/acme-challenge/*` and the Worker route `example.com/*`. It printed `ok` for `https://example.com` and `MISSING` for `http://example.com`, and exited with 1, because an `http://` request matches only the Worker route. I did not run it against a live Cloudflare API response.

## Checking the live host

The route table says what should happen. The Pages debugging page suggests a `curl` request to `/.well-known/acme-challenge/randomstring` to see what does happen. I extended that idea: request the path on the custom domain, on the `pages.dev` address and on the `workers.dev` address, then compare the status, the `content-type` and the page text.

```bash
# Usage: bash probe.sh example.com example.pages.dev site-worker.example.workers.dev
# First version: compares raw body hashes. See the note below about zone rewrites.
path="/.well-known/acme-challenge/probe-$(date +%s)"
for host in "$@"; do
  curl -s -o "body-$host.html" -w "%{http_code} %{content_type}  $host\n" "https://$host$path"
done
sha256sum body-*.html # stock macOS: shasum -a 256 body-*.html
```

If the custom domain matches the `pages.dev` answer and not the `workers.dev` answer, Pages owns the path. I ran this script with curl 8.24 against three unrelated public hosts to confirm that it runs and prints status, content type and body hashes. The host names in the usage line are placeholders, so substitute your own.

The probe requests HTTPS only. Pages validates over HTTP, so the probe does not catch an exception limited to `https://` in front of a Worker route with no scheme. The route-table check above covers that case.

The script above is the first version of my check, and it has a trap. On a state that was correct, my check reported that it could not tell who answers. Two zone settings, Email Address Obfuscation and JavaScript Detections, rewrote the HTML on the custom domain only. They also change it on each response: the obfuscated addresses use a new key, and the detection script carries a new ray id. So with either setting on, the custom domain's hash never equals the `pages.dev` hash.

My fix removed the rewrites from every answer before the comparison. It deleted each `<script>` element whose text mentions `/cdn-cgi/`, and it decoded each obfuscated address back to plain text. Without a step like that, trust the hash comparison only when both settings are off on the zone. Otherwise compare only the status and the `content-type`.

## A related trap: the Pages build still runs

With routes in front, the Pages project is the fallback, and a rollback returns to whatever Pages last built. If its production build is still connected to the repository, a later push to `main` builds the repository again as a Pages site. In my case the repository now produced the Worker's output folder, so that build would have published the Worker's output as the Pages site, which is exactly the fallback a rollback returns to.

I turned off the Pages production build before the move. As a side effect, a merge to `main` no longer deploys anything, so deploying the Worker is now its own step.

## When this applies

This applies when:

- A Pages site on a Cloudflare zone moves to a Worker through zone routes, and the Pages custom domain stays as the fallback.
- More generally, a Worker route covers a host that some other product validates over HTTP.

It does not apply when the host is already a Workers Custom Domain. There the Worker owns the certificate, and Pages has no custom domain on that host to validate.

## Takeaway

A catch-all Worker route in front of a Pages custom domain takes every path, including the one Pages needs for certificate validation. One route with no Worker per host, on `/.well-known/acme-challenge/*`, gives that path back. Create those routes before the Worker routes, delete them last, and confirm the result with the route-table check and a probe that compares the custom domain against the `pages.dev` and `workers.dev` answers.

I checked the Cloudflare documentation quoted here on 2026-12-17. The route table, the `script: ""` detail and the HTML rewrite issue come from one migration in December 2026.

## References

- [Migrate from Pages to Workers: Migrate a live custom domain](https://developers.cloudflare.com/workers/static-assets/migration-guides/migrate-from-pages/): the migration guide whose optional step adds a temporary Worker route in front of the Pages custom domain.
- [Workers Routes: matching rules](https://developers.cloudflare.com/workers/configuration/routing/routes/): states that the most specific pattern wins, that a route with no Worker negates less specific patterns, and how an `http://` or `https://` prefix limits a pattern.
- [Debugging Pages: Blocked HTTP validation](https://developers.cloudflare.com/pages/configuration/debugging-pages/): lists a Worker in front of the domain as a cause of blocked validation and shows the `/.well-known/acme-challenge/` probe.
