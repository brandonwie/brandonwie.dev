---
title: 'Next.js 16.5의 `next dev`가 AGENTS.md에 managed block을 써 넣어요'
description: >-
  Next.js 16.5부터 `next dev`는 시작할 때마다 AGENTS.md에 agent용 managed block을
  맞춰 넣고, 세 block 중 두 개가 기본으로 켜져 있어요. block마다 끄는 스위치가 따로
  있고, next-env.d.ts는 별도로 처리해야 해요.
date: 2026-12-10T00:00:00.000Z
updated: '2026-12-17'
tags:
  - frontend
  - nextjs
  - git
  - ai-agents
  - developer-experience
  - transferable
category: frontend
draft: false
lang: ko
source_lang: en
source_slug: nextjs-dev-writes-agents-md-managed-blocks
source_updated: '2026-12-17'
translation_date: '2026-12-17'
---

Next.js를 16.4.6에서 16.5.1로 올리고 팀 repository에서 처음 `next dev`를 띄웠더니, 처음 보는 로그 한 줄이 찍히고 앱 폴더에 새 file이 하나 생겼어요. AI coding agent에게 지시를 전하는 `AGENTS.md` file이었어요. 아무도 만들어 달라고 한 적이 없었고, Git이 추적하지도 않았고, ignore 목록에도 없었어요.

이번 글에서는 이 file이 어디서 오는지, 지워도 왜 다시 생기는지, 그리고 이를 막는 config 스위치 두 개를 정리해요. 같은 실행에서 `next dev`가 바꾸는 두 번째 file인 `next-env.d.ts`도 다루는데, 이 file은 스위치로 막을 수 없어요.

**Next.js 16.5.1에서 2026-12-10에 확인했어요.** 아래에 나오는 임시 repository 재현은 2026-12-17에 따로 돌려 본 확인이에요. 16.x의 이전 release는 확인하지 않았어요. 이 영역은 빠르게 바뀌니까, 아래에 링크한 문서 페이지의 version history를 지금 쓰는 버전과 맞춰 보세요.

## 업그레이드 후에 생긴 일

dev server가 시작하면서 이 한 줄을 출력했어요.

```text
Generated upgrade instructions in AGENTS.md. Set `experimental.agentUpgrade: false` in next.config to disable.
```

config에는 이미 `agentRules: false`가 들어 있었기 때문에 이 file이 생긴 게 의외였어요. 팀이 함께 쓰는 repository에서 이렇게 추적되지 않는 file이 생기면, dev server를 띄운 개발자마다 작업 트리가 지저분해지고 다음 `git add -A`에서 그대로 commit돼요. 같은 환경에서 깨끗한 트리에 `next build`를 돌렸을 때는 file이 생기지 않았어요.

2026-12-17에 따로 돌린 재현에서 이 현상만 떼어 봤어요. 버리는 용도의 Git repository에 Next.js 16.5.1로 최소한의 App Router 앱을 만들었어요. commit된 config에는 `agentRules: false`만 넣었고, `next-env.d.ts`는 추적되는 상태였어요. `next dev`를 한 번 띄웠다가 끄고 나면 이렇게 나와요.

```text
$ git status --porcelain
 M next-env.d.ts
?? AGENTS.md
```

dev server를 한 번 띄웠을 뿐인데 file 두 개가 바뀌었어요. 먼저 `AGENTS.md`를 살펴보고, `next-env.d.ts`는 뒤에서 따로 다뤄요.

## 생성기 세 개가 file 하나를 나눠 써요

16.5.1에서는 config 옵션 세 개가 각자 `next dev`가 실행되는 폴더의 `AGENTS.md`에 block을 하나씩 써 넣을 수 있어요. block마다 자기만의 HTML 주석 marker로 감싸져 있어서, Next.js는 block 하나만 고치거나 지우고 file의 나머지는 건드리지 않아요.

| 옵션 | 기본값 | Block marker | 추가된 버전 |
| --- | --- | --- | --- |
| `agentRules` | 켜짐 | `nextjs-agent-rules` | 16.3.0 |
| `experimental.agentUpgrade` | `'security'`(켜짐) | `nextjs-agent-upgrade` | 16.4.0 |
| `experimental.agentFeedback` | 꺼짐 | `nextjs-agent-feedback` | 16.4.0 |

세 옵션은 서로 독립적으로 동작해요. agentRules 문서도 이 점을 분명히 적어 두었고, 꺼야 할 스위치도 전부 짚어 줘요. "To prevent next dev from creating any managed blocks, also set experimental.agentUpgrade: false and leave experimental.agentFeedback disabled." `next dev`가 managed block을 아예 만들지 않게 하려면 `experimental.agentUpgrade`도 `false`로 두고 `experimental.agentFeedback`은 끈 채로 두라는 안내예요.

의외였던 이유가 여기서 풀려요. `agentRules: false`가 막은 건 문서 규칙 block뿐이에요. 이 block은 agent에게 설치된 버전과 함께 들어 있는 문서를 가리켜 줘요. upgrade block은 `experimental.agentUpgrade` 담당이라 `agentRules: false`로는 전혀 막히지 않았어요. 이 옵션의 기본값은 `'security'` 정책이고, 문서의 설명은 다음과 같아요. "Checks stable installations for security advisories and recommends a safe upgrade when one is available." 안정 버전 설치본에 보안 권고가 있는지 확인하고, 안전한 업그레이드가 있으면 권한다고 해요.

시점도 문서와 맞아떨어져요. `agentUpgrade`는 16.4.0부터 있었고, 16.5.0의 version history에는 "next dev synchronizes the managed upgrade block on every startup."이라고 적혀 있어요. 시작할 때마다 upgrade block을 맞춰 넣는다는 거죠. 이번에는 config를 하나도 바꾸지 않았는데 16.5.1로 올린 뒤 처음 file이 생겼으니, minor release 하나만으로 쓰기가 시작된 셈이에요.

새로 생긴 upgrade block은 짧아요.

```markdown
<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
```

## block을 지워도 다시 생기는 이유

`AGENTS.md`나 그 안의 block을 지워도 다음에 띄울 때까지만 사라져 있어요. rules block도 스스로 그렇게 밝혀요. "Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean." diff에서 지워 봐야 commit되지 않은 변경이 다시 생길 뿐이고, 작업과 함께 commit해야 트리가 깨끗하게 남는다는 거예요.

2026-12-17 재현에서도 upgrade block이 똑같이 움직였어요. `rm AGENTS.md`로 지우고 `next dev`를 한 번 더 띄우니 `git status --porcelain`에 다시 `?? AGENTS.md`가 나타났어요. 쓰기를 막는 방법은 config 스위치뿐이에요.

coding agent가 dev server나 build를 돌리는 팀이라면 영향이 하나 더 있어요. reminder가 켜져 있으면 agentUpgrade 문서 설명대로 동작해요. "When a coding agent runs next dev or next build, the first eligible reminder stops the command with instructions to report the upgrade." 조건에 맞는 첫 reminder가 명령을 멈추고, 업그레이드를 보고하라는 지시를 남겨요. 곧바로 같은 명령을 다시 돌리면 경고만 남기고 계속 진행돼요. 그래서 검증 단계에서 `next build`를 돌리는 agent는 첫 reminder에서 중간에 멈춰 버리기도 해요.

## 두 번째 변경: `next-env.d.ts`

`next-env.d.ts`는 Next.js가 project 루트에 두는 TypeScript 선언 file이에요. `next build`나 `next typegen`이 만든 file을 추적하고 있다면, 이 file은 `.next/types`에서 route 타입을 import해요. 그런데 `next dev`를 돌리고 나면 같은 file이 `.next/dev` 쪽을 가리켜요.

```diff
 /// <reference types="next" />
 /// <reference types="next/image-types/global" />
-import "./.next/types/routes.d.ts";
-import "./.next/types/root-params.d.ts";
+import "./.next/dev/types/routes.d.ts";
+import "./.next/dev/types/root-params.d.ts";
```

설치된 16.5.1 package를 들여다보면 이유가 보여요. dev server 단계에서 config loader가 `distDir`를 원래 출력 폴더 아래의 `dev` 하위 폴더로 바꾸고, `next-env.d.ts`를 쓰는 코드는 그 `distDir`를 기준으로 import 경로를 만들어요. agent 관련 스위치는 이 file에 아무 영향도 주지 않아요.

## 생성기 끄기

세 스위치를 모두 알고 나면 해결책은 config 두 줄이에요. 기본으로 켜진 생성기 두 개를 끄고, 세 번째는 설정하지 않고 그대로 둬요.

```js
// next.config.js
/** @type {import('next').NextConfig} */
const nextConfig = {
  // Stops the documentation-rules block in AGENTS.md.
  agentRules: false,
  // Stops the upgrade block and the upgrade reminders.
  experimental: { agentUpgrade: false },
  // experimental.agentFeedback is off by default: leave it unset.
};

module.exports = nextConfig;
```

옵션을 `false`로 두면 정리까지 해 줘요. 다음 `next dev` 때 Next.js가 그 옵션이 맡은 block을 지워요. agentRules 문서에는 이런 설명도 있어요. "If the file contained only the managed block, Next.js deletes the file instead of leaving it empty." file에 managed block만 있었다면 빈 file로 남기지 않고 file 자체를 지워요. 그래서 config를 바꾼 뒤 dev server를 한 번만 띄우면, 앞서 생겼던 file이 사라져요.

2026-12-17 재현에서는 다음 시작 때 block을 지웠다는 로그가 찍혔어요.

```text
✓ Removed upgrade instructions from AGENTS.md because `experimental.agentUpgrade` is disabled.
```

그 뒤로 `git status`에는 `AGENTS.md`가 더 이상 나오지 않았어요.

```text
$ git status --porcelain
 M next-env.d.ts
```

`agentUpgrade: false`는 reminder도 함께 꺼요. 이 옵션은 `'security'`, `'latest'`, `'experimental-future'` 값도 받아요. 문서 표현으로는 "The option does not upgrade the app automatically."예요. 앱을 자동으로 업그레이드하지는 않는다는 거죠. 이 옵션이 정하는 건 reminder와 `next upgrade --agent`의 기본 정책뿐이에요.

config를 바꾼 뒤, 그리고 앞으로 Next.js 버전을 올릴 때마다 아래처럼 간단히 확인해 보면 돼요.

```bash
npm run dev               # wait for "Ready", then stop the server
git status --porcelain    # expect no AGENTS.md
```

## `next-env.d.ts`를 Git에서 빼기

이제 status 출력에는 한 줄만 남았어요. TypeScript configuration 문서는 이 file을 생성물로 보고 다음처럼 안내해요. "Add it to .gitignore. If your project already tracks the file, remove it from Git." `.gitignore`에 추가하고, 이미 추적 중이라면 Git에서 빼라고 해요.

```bash
echo "next-env.d.ts" >> .gitignore
git rm --cached next-env.d.ts
git add .gitignore
git commit -m "Stop tracking next-env.d.ts"
```

`git rm --cached`는 index에서만 file을 빼고 로컬 사본은 남겨 둬요. 그래서 editor에서는 여전히 이 file이 보여요. commit에 경로 목록을 일부러 붙이지 않았어요. `git commit <paths>`는 그 경로를 작업 트리에서 stage하기 때문에, 거기에 `next-env.d.ts`를 적으면 file이 다시 추가돼요.

CI에서 새로 checkout하면 이제 이 file이 없어요. 같은 문서에 따르면 `next dev`, `next build`, `next typegen`이 file을 다시 만들어 줘요. dev server도 build도 돌리지 않는 type-check job이라면 먼저 `next typegen`을 돌려야 해요.

```yaml
# a GitHub Actions job, after checkout and Node setup
- run: npm ci
- run: npx next typegen
- run: npx tsc --noEmit
```

`next typegen`은 `.next/types` 형태의 `next-env.d.ts`와 함께, 그 file이 import하는 route 타입도 만들어요. 팀이 아직 이 file을 추적하고 있다면, dev server를 돌린 뒤 `git restore next-env.d.ts`로 commit된 버전을 되돌리면 돼요.

## 설치된 package에서 확인한 내용

이 글의 몇몇 주장은 공개 문서가 아니라 설치된 16.5.1 package를 직접 읽고 얻은 거예요. 어떤 file을 보면 되는지는 agentRules 문서가 직접 알려 줘요. `node_modules/next/dist/server/lib/generate-agent-files.js`예요.

- 대상은 `AGENTS.md` 하나뿐이에요. 16.5.1에서 이 module이 file을 쓰거나 지울 때는 늘 project 폴더에 `AGENTS.md`라는 이름을 붙여요. 다른 agent file 이름은 등장하지 않아요. config 주석에 rules block이 다른 agent file에 들어간다고 적혀 있다면, 16.5.1의 실제 동작과는 맞지 않아요.
- 쓰기는 dev server 시작 경로에 있어요. "Generated upgrade instructions" 메시지는 dev server 시작 코드에서 나와요. 깨끗한 트리에서 `next build`를 돌렸을 때 file이 생기지 않았던 관찰과도 맞아요. 다만 reminder 자체는 두 명령 모두에서 나타날 수 있어요.
- `.next/dev` 경로는 dev server 단계에서 config loader가 `distDir`에 `dev` 하위 폴더를 붙이고, 그 값으로 `next-env.d.ts`를 쓰기 때문에 생겨요.

이 내용은 설치된 버전 하나를 관찰한 결과이고, 문서로 보장된 동작은 아니에요.

## block을 켜 두는 게 나은 경우

모든 project에서 전부 끄는 게 정답은 아니에요. agent가 설치된 버전에 맞는 문서 안내를 받게 하고 싶다면 `agentRules`를 켜 두고 block을 commit하세요. block 안의 설명대로 commit해 두면 트리가 깨끗하게 유지돼요. 그리고 팀에 Next.js 보안 권고를 받을 다른 경로가 없다면, 기본값인 `'security'` 정책이 바로 그 경로예요. 이걸 끄면 reminder도 사라지니, 다른 방식으로 보안 권고를 확인해야 해요.

이 스위치들이 가장 잘 맞는 곳은 agent 지시 file을 직접 손으로 쓰는 project, 생성된 file이 트리에 나타나면 안 되는 project, 그리고 coding agent가 `next dev`나 `next build`를 돌리는데 reminder 때문에 멈추면 안 되는 project예요.

## 정리

Next.js 16.5.1에서 `AGENTS.md`에는 managed block이 최대 세 개까지 들어가고, block마다 스위치가 따로 있어요. `agentRules: false`만으로는 기본으로 켜진 upgrade block이 그대로 남아요. `agentRules`와 `experimental.agentUpgrade`를 모두 `false`로 두면 쓰기가 멈추고, 다음 시작 때 file도 지워져요. `next-env.d.ts`는 별개의 문제이고, 문서의 답은 이 file을 Git에서 빼는 거예요. 이번에는 minor release 하나로 이 모든 일이 시작됐으니, 버전을 올릴 때마다 `next dev`를 한 번 띄우고 `git status`를 읽어 보는 정도면 부담 없는 확인이 돼요.

## 참고 자료

- [next.config.js Options: agentRules](https://nextjs.org/docs/app/api-reference/config/next-config-js/agentRules): rules block, `false`로 둘 때의 정리 동작, 세 옵션의 관계
- [next.config.js Options: agentUpgrade](https://nextjs.org/docs/app/api-reference/config/next-config-js/agentUpgrade): 정책 종류, coding agent에 대한 reminder 동작, 16.5.0의 시작 시 동기화 변경
- [Configuration: TypeScript](https://nextjs.org/docs/app/api-reference/config/typescript): `next-env.d.ts`가 생성되는 방식과 Git에서 빼라는 권고
