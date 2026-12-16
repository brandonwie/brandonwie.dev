---
title: Pages custom domain 앞에 둔 Worker route는 인증서 확인 경로까지 가로채요
description: >-
  example.com/* 같은 Worker route는 Pages가 custom domain 인증서를 검증하는
  /.well-known/acme-challenge/* 경로까지 잡아요. host마다 Worker 없는 route를
  하나씩 두면 이 경로를 Pages에 돌려줄 수 있어요.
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
lang: ko
source_lang: en
source_slug: cloudflare-worker-route-over-pages-custom-domain
source_updated: '2026-12-17'
translation_date: '2026-12-17'
---

작은 개인 사이트를 Cloudflare Pages에서 Cloudflare Worker로 옮겼어요. 운영 중인 Pages custom domain 앞에 zone route를 추가하는 방식이었죠. DNS는 하나도 바꾸지 않았고, route만 지우면 트래픽은 곧바로 Pages로 돌아가요. 처음에 놓친 점이 있었어요. 같은 route가 `/.well-known/acme-challenge/*`까지 잡고 있었는데, 이 경로는 Pages가 그 custom domain의 인증서를 검증할 때 쓰는 곳이에요.

해결책은 host마다 Worker 없는 route를 하나씩 두는 거예요. 이 글에서는 route가 왜 그 경로를 잡는지, 이 해결책을 어떤 순서로 추가하고 지워야 하는지, 실제 운영 host에서 어떻게 확인했는지 차례로 정리해요.

## 구성: test 단계를 그대로 운영에 쓰기

Cloudflare의 migration guide에는 운영 중인 custom domain을 Pages에서 Workers로 옮기는 방법이 나와 있어요. 선택 사항인 두 번째 단계에서는 Pages custom domain을 살려 둔 채로 custom domain에 맞는 임시 Worker route를 추가해요. 예를 들면 `example.com/*` 같은 route예요. guide에는 이렇게 적혀 있어요. "At this stage, you can remove the route to return traffic to Pages." route만 지우면 트래픽이 다시 Pages로 간다는 얘기죠.

guide가 안내하는 최종 상태는 이와 달라요. Pages DNS record와 custom domain을 지우고 그 자리에 Workers Custom Domain을 추가하죠. 그러면서 이렇게 경고해요. "Plan for a possible interruption between deleting the record and adding the Worker Custom Domain." record를 지우고 Worker Custom Domain을 추가하기까지 서비스가 잠깐 끊길 수 있으니 미리 대비하라는 거예요.

저는 이 중간 상태를 한동안 운영 구성으로 그대로 썼어요.

| 구성 요소 | 역할 |
| --- | --- |
| `example.com/*`를 Worker로 보내는 route | apex host 요청에 Worker가 응답해요 |
| `www.example.com/*`를 Worker로 보내는 route | www host 요청에 Worker가 응답해요 |
| custom domain 두 개가 연결된 Pages project | fallback: route를 지우면 다시 Pages가 응답해요 |

route 단계는 언제든 되돌릴 수 있어요. 반면 Workers Custom Domain 단계는 DNS를 바꾸고 잠깐 공백이 생길 수 있어서, Worker가 운영에서 한동안 문제없이 돌아간 뒤로 미뤄도 돼요.

## 문제: route가 인증서 경로까지 덮어요

Pages custom domain은 자기 인증서를 따로 갖고 있고, Pages는 이 인증서를 HTTP로 검증해요. Pages debugging 문서는 이렇게 설명해요. "Pages uses HTTP validation and needs to hit an HTTP endpoint during validation." 이어서 검증을 방해할 수 있는 제품을 나열하는데 그중에 Worker도 있고, 그런 경우 "validation cannot be completed", 즉 검증을 끝낼 수 없다고 해요.

`example.com/*` 같은 route는 그 host의 모든 경로에 걸려요. `/.well-known/acme-challenge/*`도 예외가 아니에요. 결국 검증 요청에 응답하는 건 Pages가 아니라 Worker예요.

옮긴 뒤 제 사이트에서 `https://example.com/.well-known/acme-challenge/x`를 probe해 보니 Worker의 404 page가 돌아왔어요. 당장 깨진 건 없었고, 검증이나 갱신이 실패하는 걸 직접 본 적도 없어요. 실패는 Cloudflare 문서를 근거로 한 예측이에요. 다음번 Pages 인증서 검증이나 갱신 요청이 Pages 대신 Worker에 닿았을 거예요.

이 문제는 옮기고 나서 review하다가 발견했어요. 옮기기 전에 한 확인 중에는 이걸 잡아낸 게 없었어요.

## 해결: host마다 Worker 없는 route 하나씩

Workers route는 Worker를 붙이지 않고도 만들 수 있어요. routes 문서에는 이렇게 나와 있어요. "A route can be specified without being associated with a Worker. This will act to negate any less specific patterns." Worker 없는 route를 두면 그보다 덜 구체적인 pattern이 무효가 돼요. 한 요청에 pattern이 여러 개 맞을 때 어떤 게 이기는지도 나와 있어요. "the most specific route pattern wins", 가장 구체적인 pattern이 이겨요.

이 점을 이용해 host마다 인증서 경로에만 Worker 없는 route를 하나씩 추가했어요. route table은 이렇게 바뀌어요.

```text
example.com/.well-known/acme-challenge/*      -> no Worker
www.example.com/.well-known/acme-challenge/*  -> no Worker
example.com/*                                 -> site-worker
www.example.com/*                             -> site-worker
```

`/.well-known/acme-challenge/<token>` 요청은 Worker route와, 그보다 구체적인 Worker 없는 route 둘 다에 맞아요. 더 구체적인 route가 이기는데 거기엔 Worker가 없으니 요청은 그대로 Pages custom domain으로 넘어가요. 나머지 경로는 지금처럼 Worker로 가요.

새로 추가한 pattern 두 개는 모두 `*`로 끝나요. routes 문서에 따르면 matching은 query string까지 포함한 전체 URL을 보고 판단해요. wildcard로 끝나는 pattern이라면 query string이 붙은 요청도 함께 걸려요.

## 쓰기 순서 정하기

인증서 경로가 한 번도 Worker에 닿지 않아야 한다면 route를 쓰는 순서가 중요해요.

1. 적용할 때는 Worker 없는 route를 먼저 만들고, 그다음에 Worker route를 만들어요.
2. 되돌릴 때는 Worker route를 먼저 지우고, 그다음에 Worker 없는 route를 지워요.

어느 쪽이든 모든 경로를 잡는 Worker route가 예외 없이 혼자 존재하는 순간은 생기지 않아요. 제 경우에는 예외를 추가할 때 이미 Worker route가 운영 중이었어요. 이 순서가 실제로 의미 있는 건 나중에 route 묶음을 다시 만들거나 되돌릴 때예요.

이번에 사이트를 옮길 때는 전체를 단계별로 나눠 진행했어요(Pages build 끄기, Worker deploy, route 쓰기). 단계마다 backup, 확인, rollback 절차를 갖췄어요.

## route table 확인하기

routes API를 읽는 script라면 챙겨야 할 부분이 하나 있어요. Worker 없는 route가 `script` field 없이 오는 게 아니라 `script: ""`로 돌아왔어요. 제가 직접 본 동작이고, Cloudflare 문서에서는 아직 찾지 못했어요. `script`가 있는지만 검사하면 이 route를 Worker가 붙은 route로 잘못 판단하게 돼요.

아래 Node.js script는 `pattern`과 `script` field를 가진 객체의 JSON 배열로 route 목록을 받아요. 그리고 인증서 경로 예외가 없는 Worker host를 하나씩 알려줘요. script가 없는 경우와 빈 문자열인 경우는 똑같이 다뤄요. scheme도 따로따로 확인하는데, routes 문서에 이런 설명이 있어서예요. "If you include `http://` or `https://`, it will only match HTTP or HTTPS requests, respectively." pattern에 scheme을 적으면 그 scheme의 요청에만 맞아요. 그런데 Pages는 HTTP로 검증하죠.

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

Node.js 26.15로 예시 route 목록 네 가지에 돌려 봤어요. 위 표의 route 네 개를 모두 넣었을 때는(예외 하나는 `script: ""`, 다른 하나는 `script` field 없음) 두 host의 두 scheme 모두 `ok`가 나오고 0으로 끝났어요. www 예외를 빼자 `http://www.example.com`과 `https://www.example.com`에 `MISSING`이 나오고 1로 끝났어요. 세 번째 목록은 두 host에 `https://` pattern을 쓰고 한쪽에만 예외를 뒀어요. 예외가 있는 host는 `ok`, 다른 host는 `MISSING`이 나오고 1로 끝났어요. 네 번째 목록에는 `https://example.com/.well-known/acme-challenge/*` 예외와 `example.com/*` Worker route를 넣었어요. `https://example.com`은 `ok`, `http://example.com`은 `MISSING`이 나오고 1로 끝났어요. `http://` 요청은 Worker route에만 맞기 때문이에요. 실제 Cloudflare API 응답에는 돌려 보지 않았어요.

## 운영 host 확인하기

route table은 어떻게 동작해야 하는지를 보여줄 뿐이에요. 실제로 어떻게 동작하는지 보려면 Pages debugging 문서가 권하는 대로 `/.well-known/acme-challenge/randomstring`에 `curl` 요청을 보내 보면 돼요. 저는 이 방법을 조금 넓혔어요. custom domain, `pages.dev` 주소, `workers.dev` 주소에 같은 경로를 요청하고 status, `content-type`, page 내용을 비교했어요.

```bash
# Usage: bash probe.sh example.com example.pages.dev site-worker.example.workers.dev
# First version: compares raw body hashes. See the note below about zone rewrites.
path="/.well-known/acme-challenge/probe-$(date +%s)"
for host in "$@"; do
  curl -s -o "body-$host.html" -w "%{http_code} %{content_type}  $host\n" "https://$host$path"
done
sha256sum body-*.html # stock macOS: shasum -a 256 body-*.html
```

custom domain 응답이 `pages.dev` 응답과 같고 `workers.dev` 응답과 다르면 그 경로는 Pages가 맡고 있는 거예요. 이 script는 curl 8.24로 서로 관련 없는 공개 host 세 곳에 돌려서, 제대로 실행되고 status, content type, body hash를 출력하는지 확인했어요. 사용법 줄의 host 이름은 예시이니 각자 환경에 맞게 바꿔 쓰면 돼요.

probe는 HTTPS로만 요청해요. Pages는 HTTP로 검증하기 때문에, scheme 없는 Worker route 앞에 `https://` 전용 예외만 둔 경우는 이 probe로 잡지 못해요. 그 경우는 앞에서 본 route table 확인이 맡아요.

위 script는 제 확인 도구의 첫 버전이고, 함정이 하나 있어요. 설정이 올바른 상태였는데도 누가 응답하는지 구분할 수 없다고 나왔어요. Email Address Obfuscation과 JavaScript Detections라는 zone 설정 두 개가 custom domain에서만 HTML을 고쳐 쓰고 있었거든요. 게다가 응답마다 결과가 달라져요. 난독화된 주소는 매번 새 key를 쓰고, detection script에는 매번 새 ray id가 들어가요. 그래서 둘 중 하나라도 켜져 있으면 custom domain의 hash가 `pages.dev` hash와 같아질 수 없어요.

제가 고친 방법은 비교하기 전에 모든 응답에서 이런 변경을 걷어내는 거였어요. 내용에 `/cdn-cgi/`가 들어간 `<script>` 요소는 지우고, 난독화된 주소는 원래 글자로 되돌렸어요. 이런 단계가 없다면 zone에서 두 설정이 모두 꺼져 있을 때만 hash 비교 결과를 믿어야 해요. 그렇지 않으면 status와 `content-type`만 비교하세요.

## 관련 함정: Pages build가 여전히 돌아요

route를 앞에 두면 Pages project가 fallback이 되고, 되돌릴 때는 Pages가 마지막으로 build한 결과로 돌아가요. Pages의 production build가 아직 repository에 연결돼 있다면, 나중에 `main`에 push할 때마다 repository가 다시 Pages 사이트로 build돼요. 제 경우에는 repository가 이미 Worker용 output folder를 만들고 있었어요. 그 상태로 build가 돌았다면 Worker의 output이 Pages 사이트로 올라갔을 거고, 바로 그게 rollback했을 때 돌아갈 fallback이 됐을 거예요.

그래서 옮기기 전에 Pages production build를 껐어요. 그 바람에 `main`에 merge해도 더는 아무것도 deploy되지 않아서, 이제 Worker deploy는 따로 해야 하는 단계가 됐어요.

## 언제 해당하나요

이런 경우에 해당해요.

- Cloudflare zone에서 운영하던 Pages 사이트를 zone route를 이용해 Worker로 옮기면서, 기존 Pages custom domain은 되돌아갈 곳으로 그대로 남겨 두는 경우.
- 더 넓게 보면, 다른 제품이 HTTP로 검증하는 host를 Worker route가 덮는 경우.

host가 이미 Workers Custom Domain이라면 해당하지 않아요. 그때는 Worker가 인증서를 갖고 있고, 그 host에는 Pages가 검증할 custom domain이 없으니까요.

## 정리

Pages custom domain 앞에 모든 경로를 잡는 Worker route를 두면, Pages가 인증서 검증에 쓰는 경로까지 가져가요. host마다 `/.well-known/acme-challenge/*`에 Worker 없는 route를 하나씩 두면 그 경로를 돌려줄 수 있어요. 이 route는 Worker route보다 먼저 만들고 가장 나중에 지우세요. 결과는 route table 확인과, custom domain 응답을 `pages.dev`, `workers.dev` 응답과 비교하는 probe로 확인하면 돼요.

여기 인용한 Cloudflare 문서는 2026-12-17에 확인했어요. route table, `script: ""` 동작, HTML 변경 문제는 2026년 12월에 사이트를 옮긴 작업 한 번에서 나온 내용이에요.

## 참고 자료

- [Migrate from Pages to Workers: Migrate a live custom domain](https://developers.cloudflare.com/workers/static-assets/migration-guides/migrate-from-pages/): 선택 단계에서 Pages custom domain 앞에 임시 Worker route를 추가하는 migration guide
- [Workers Routes: matching rules](https://developers.cloudflare.com/workers/configuration/routing/routes/): 가장 구체적인 pattern이 우선하고, Worker 없는 route가 덜 구체적인 pattern을 무효로 만들며, `http://`나 `https://`로 시작하는 pattern은 해당 scheme에만 맞는다고 설명하는 문서
- [Debugging Pages: Blocked HTTP validation](https://developers.cloudflare.com/pages/configuration/debugging-pages/): domain 앞에 둔 Worker를 검증이 막히는 원인으로 들고 `/.well-known/acme-challenge/` probe를 안내하는 문서
