---
title: '부재에 기댄 검증: 로그 0건은 통과가 아니에요'
description: >-
  수정 뒤 일치하는 로그가 0건이면 수정이 통했다는 뜻일 수도, code path에 traffic이
  아예 닿지 않았다는 뜻일 수도 있어요. 같은 기간에 baseline query를 돌리면 둘을
  구분할 수 있고, gate에 세 번째 판정인 INCONCLUSIVE가 생겨요. 같은 함정이 출력
  없는 hook, 출력만 하는 check, timeout에도 숨어 있어요.
date: 2026-05-13T00:00:00.000Z
updated: '2026-12-10'
tags:
  - general
  - devops
  - transferable
category: general
draft: false
lang: ko
source_lang: en
source_slug: verification-by-absence-footgun
source_updated: '2026-12-10'
translation_date: '2026-12-10'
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
---

간헐적인 버그의 수정을 확인할 때 *deploy 후 traffic으로 N시간 안에 버그가 다시 나오지 않으면 issue를 닫는다* 같은 규칙을 둔 verification gate를 쓰는 방법이 있어요. N시간이 지나고 버그 패턴으로 돌린 로그 query가 0건을 돌려주면 결과는 깨끗해 보여요.

그런데 이 시점에 issue를 닫으면 query로는 확인할 수 없는 가정에 기대게 돼요. 0건이라는 결과는 적어도 두 가지로 읽히는데, 로그만 봐서는 어느 쪽이 맞는지 알 수 없어요. 이 글에서는 그 두 가지 해석과 둘을 구분할 때 제가 쓰는 baseline query를 다뤄요. 로그 query가 아예 없는 곳에서 나타나는 같은 실수도 함께 살펴봐요. 아무도 돌리지 않는 test suite, 아무것도 출력하지 않은 hook, 출력만 하는 check script, timeout으로 끝난 대기가 그런 곳이에요.

## 0건을 읽는 두 가지 방법

아무것도 찾지 못한 채 기간이 끝나면 빈 결과는 다음 둘 중 하나를 뜻해요.

1. **수정이 통했어요.** Traffic이 버그가 있던 code path를 실제로 지나갔고 수정한 코드도 동작했어요. 사용자 눈에 보이는 실패는 나오지 않았고요.
2. **그 path가 한 번도 실행되지 않았어요.** 기간 내내 traffic이 그 code path에 닿지 않았어요. 수정이 완전히 망가져 있었더라도 query는 똑같이 0건을 돌려줬을 거예요.

두 경우 모두 똑같이 빈 결과를 내요. 실제로는 두 번째인데 첫 번째로 읽으면 있지도 않은 증거를 근거로 gate를 닫게 돼요. Issue는 해결됨으로 표시되고, 실패는 그 path에 traffic이 돌아올 때마다 다시 나타나요.

제 프로젝트 중 하나인 crucio에서 MinIO의 `stat_object` 호출을 감싼 retry helper를 검증하다가 이 상황을 겪었어요. Gate query는 0건을 돌려줬고 baseline traffic query도 마찬가지였어요. 기간 동안 retry helper는 실행될 기회가 한 번도 없었어요. 그러니 깨끗한 gate 결과는 helper가 제대로 동작하는지를 전혀 말해 주지 못했죠.

이 실수의 일반적인 형태에는 [무지에 호소하는 오류(argument from ignorance)](https://en.wikipedia.org/wiki/Argument_from_ignorance)라는 이름이 있어요. 이 오류를 다룬 Wikipedia 문서가 배경지식으로 쓸 만해요. Gate에서 만나는 버전은 범위가 더 좁고 더 실용적이에요. 빈 결과를 통과로 치려면 무엇이 먼저 참이어야 할까요?

## 그 path가 실행되기는 했는지 묻기

조용한 로그를 gate 통과로 보기 전에 저는 같은 기간에 영향받는 code path의 **baseline 활동**을 조회해요. 질문은 세 가지이고 약한 것부터 강한 것 순서예요.

1. **관련 요청이 들어왔나요?** 버그가 있는 path를 움직이는 것이라면 무엇이든 세는 거예요. HTTP 요청, queue 메시지, cron job 실행 같은 것들이요.
2. **버그를 일으키는 형태가 나타났나요?** 느린 query나 큰 payload, 권한 없는 사용자처럼 버그에 특정한 자극이 필요하다면 개수만으로는 부족해요. 그 형태를 한 번도 담지 않은 요청은 path를 지나가기는 해도 버그를 건드리지는 않아요.
3. **수정 전 로그에서 비슷한 traffic일 때 버그가 보였나요?** Deploy 전 기간에 요청 K건당 실패가 N건이었는데 deploy 후 기간에는 최소 K건의 요청 동안 실패가 0건이라면 그게 수정이 통했다는 긍정적인 증거예요.

이 중 하나도 없으면 gate를 PASSED가 아니라 INCONCLUSIVE로 기록해요.

제가 아는 한 가장 강한 증거는 수정 전과의 비교예요. 제가 따져 본 바로는 여기서 중요한 건 K가 같아야 한다는 점이고요. 이전보다 훨씬 적은 요청에서 실패가 0건이라면 실패율이 낮아진 게 아니라 노출이 줄어든 거예요. 서비스가 요청마다 로그를 남긴다면 첫 번째 질문에 답하는 비용은 버그 query와 같은 종류의 query 하나예요. 아래 script에 그 모습이 그대로 나와요.

## 판정은 두 개가 아니라 세 개

Baseline이 있으면 gate의 결과가 두 가지에서 세 가지로 늘어나요.

| 판정 | 일어난 일 | 여기서 알 수 있는 것 |
| --- | --- | --- |
| PASS | path가 실행됐고 버그가 터질 기회도 있었지만 터지지 않음 | 실제 노출 속에서 수정이 통함 |
| FAIL | 충분한 심각도로 단 한 번이라도 버그가 터짐 | 수정이 통하지 않음 |
| INCONCLUSIVE | 버그는 터지지 않았지만 path가 실행됐는지는 알 수 없음 | 아직은 아무것도 없음. 닫을 때가 아니라 노출이 더 필요함 |

INCONCLUSIVE는 약한 PASS가 아니에요. 다음에 할 일이 달라요. 기간을 늘리거나 그 path를 실행시키는 synthetic traffic(사용자가 아니라 일부러 만들어 낸 요청)을 넣어야 해요. 아니면 아직 답이 나지 않은 질문이라고 솔직하게 기록해 두거나요. 제 생각에는 *아직 모르겠고, 더 필요한 건 이거예요*라고 말하는 팀은 신뢰를 쌓아요. 있지도 않은 증거로 incident를 닫는 팀은 그 신뢰를 깎아 먹고요.

## Script로 옮긴 baseline query

아래는 `POST /api/v1/foo/finalize`의 deploy 후 gate용으로 이 패턴을 옮긴 bash script예요. Google Cloud Logging을 대상으로 `gcloud logging read`를 써요. `foo-api`는 서비스 이름이고 `my-error-anchor`는 버그 로그 줄에만 있는 고유한 문자열이에요. 두 `<gate-…>` placeholder에는 기간의 시작과 끝 timestamp가 들어가요. `2026-01-01T00:00:00Z` 같은 형식이에요.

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

각 부분이 들어간 데는 이유가 있어요.

- **`set -o pipefail`과 `||` 분기.** 이게 없으면 실패한 query(만료된 credential, 잘못된 filter)는 entry를 하나도 출력하지 않아요. `wc -l`은 0줄을 세고 성공하고요. 결국 오류가 0이라는 개수로 바뀌어요. 버그 query에서 이런 일이 생기고 baseline query는 정상이라면 script는 PASS를 출력해요. 검증 script 안에서 부재에 기댄 검증이 일어나는 거죠. `pipefail`이 있으면 실패한 query 때문에 변수 할당도 실패하고, script는 ERROR 줄과 exit code 2를 내며 멈춰요.
- **Baseline query에는 `--limit`을 두지 않아요.** 개수가 곧 노출이라서 query가 개수에 상한을 걸면 안 돼요.
- **`--freshness` 대신 절대 timestamp.** 이유는 [gcloud의 `--freshness` flag](/ko/posts/gcloud-logging-freshness-flag-semantics)를 다룬 글에 정리해 뒀어요. 이 flag는 deploy 시점이 아니라 명령을 실행한 순간부터 거꾸로 계산해요.
- **판정마다 exit code 하나.** PASS는 0, FAIL은 1, ERROR는 2, INCONCLUSIVE는 3으로 종료해요. 그래서 exit code를 보고 움직이는 pipeline이 INCONCLUSIVE를 PASS로 착각할 일이 없어요.

이 script는 세 질문 중 첫 번째에만 답해요. 여기서 PASS는 path에 traffic이 들어왔고 버그 패턴은 나타나지 않았다는 의미예요. 버그를 일으키는 형태나 수정 전 비교를 확인하려면 그 버그에 맞춘 filter가 필요해서 이 sketch에서는 뺐어요.

## 로그 query가 없어도 같은 함정이 있어요

Traffic 사례는 이벤트가 하나도 없는 기간의 이야기였어요. 같은 실수는 살펴볼 로그 기간이 아예 없는 곳에서도 나타나요. 아래 형태마다 적은 비용으로 빠져나올 방법이 있어요.

### 아무도 돌리지 않는 gate

더 강한 형태는 신호를 한 번도 내보낸 적 없는 gate예요. CI가 붙어 있지 않은 test suite가 바로 그래요. 이런 suite에는 세 가지 상태(통과, 실패, 한 번도 실행되지 않음)가 있는데 CI가 없으면 밖에서 볼 때 셋이 똑같아 보여요. 아무것도 suite를 돌리지 않으니 빨간 build도, 알림도, 실패 badge도 없어요. 지켜보는 사람 눈에는 초록불인 suite가 만드는 것과 똑같은 침묵만 보이죠.

문서화까지 거치면 상황이 더 나빠져요. Repository를 살펴보는 사람은 무엇을 확인하는지 *적혀 있는* assertion을 보고 그걸 시스템이 강제하는 동작으로 받아 적어요. 제가 얻은 교훈은 이래요. 코드를 읽으면 그 코드가 무엇을 한다고 주장하는지가 보이고, 실행해 보면 실제로 무엇을 하는지가 보여요. 실행된 적 없는 gate를 문서로 정리하면 의도한 동작은 충실히 기록하면서도 그 gate가 단 한 번도 지켜진 적 없다는 사실은 끝내 모르고 지나갈 수 있어요.

적은 비용으로 이걸 가려내는 방법은 baseline query와 모양이 같아요. Suite를 돌리고 exit code를 읽으면 돼요. 실패한다면 다음 질문은 언제부터 실패해 왔느냐예요. Test file의 history와 그 test가 검사하는 코드의 history를 비교하면 대략적인 답이 나와요(경로는 placeholder예요).

```bash
# How many commits has the test file seen?
git log --oneline -- tests/test_totals.py

# Has line 2 of the code under test ever changed? -L follows a line range.
git log -L 2,2:src/totals.py
```

File에 commit이 하나뿐이고 한 번도 바뀐 적 없는 줄을 검사하는 test라면 높은 확률로 초록불이 켜진 적이 한 번도 없어요. 확실하다고 하지 않고 *높은 확률로*라고 한 건 두 file이 그대로여도 환경이나 dependency, test 데이터는 바뀔 수 있기 때문이에요.

제가 보는 순서는 이래요. 검증되지 않은 suite 위에 CI를 얹는다고 이 문제가 고쳐지지는 않아요. 빨간불을 더 빨리 보게 될 뿐이에요. 저라면 측정 도구부터 고치고 CI에 붙이는 건 그다음에 하겠어요.

### 아무것도 출력하지 않은 hook

제 tooling repository인 b3에서 어떤 `git push`가 아무것도 호출하지 않았다는 주장이 관찰 하나에 기대고 있었어요. 그 push의 pre-push hook이 아무것도 출력하지 않았다는 관찰이었죠. 실제로는 push에 `--no-verify`가 붙어 있어서 hook을 건너뛴 거였어요. 이건 침묵이 아니라 명령에 관한 사실이에요.

*Hook이 아무것도 출력하지 않았으니 아무것도 실행되지 않았다*는 말은 겉모습만 바뀐 같은 논리예요. 부재를 증거로 삼는 거죠. 성립하는 주장은 침묵 대신 호출에 기대요. 명령에 `--no-verify`가 붙어 있었고 [git-push 문서](https://git-scm.com/docs/git-push#Documentation/git-push.txt---no-verify)는 이 flag를 쓰면 "hook을 완전히 우회한다"고 설명해요. 그러니 pre-push hook은 실행되지 않았어요. 이 진술은 확인할 수 있고 범위도 알맞게 좁아요. 그 명령이 띄운 다른 subprocess 이야기는 전혀 하지 않거든요. 여기서 제가 얻은 건 보지 못한 것이 아니라 실행한 것에서부터 추론하자는 거예요.

### 출력만 하는 check script

역시 b3에서 한 canary script(무언가가 동작한다는 걸 일찍 보여주려는 작은 check)가 본 것을 나열하고는 무조건 성공 줄로 끝났어요. 그래서 빈 transcript도 통과했어요. 마지막 줄이 늘 성공이라고 말하는 check는 잘 돈 실행에도 아예 돌지 않은 경우에도 같은 결과를 보고해요.

해결책은 script가 기대하는 긍정적인 증거(정확한 명령, 거부 응답, 살아남아야 할 상태)를 assert하고 하나라도 빠지면 0이 아닌 exit code로 종료하게 만드는 거예요. 아래는 최소한의 sketch예요. 증거 세 줄은 placeholder예요.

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

이런 check를 빈 입력과 잘못됐다는 걸 이미 아는 입력에 돌려 보면 exit code를 믿어도 되는지 알 수 있어요. 이 check는 빈 file에서 세 항목이 모두 빠졌다고 출력하고 1로 종료해요. 첫 줄만 담긴 transcript에서도 1로 종료하고요. 읽을 수 없는 경로는 FAIL이 아니라 exit code 2의 ERROR예요.

### Timeout으로 끝난 대기

같은 b3 session에서는 timeout에 걸린 watcher가 깨끗한 로그로 보고됐어요. 시간 제한이 있는 대기가 만료됐다면 아무것도 관찰하지 못한 거예요. 여기서 얻은 규칙은 이래요. Timeout이 난 경우에는 전용 메시지와 전용 exit code를 주고, 누구든 조건이 충족됐다고 보고하기 전에 그 exit code부터 확인해요.

이미 이렇게 동작하는 표준 도구가 있어요. GNU coreutils의 [`timeout`](https://man7.org/linux/man-pages/man1/timeout.1.html) 명령은 자신이 실행한 명령이 시간을 넘기면 status 124로 종료해요(`--preserve-status`를 주지 않은 경우). 덕분에 timeout이 명령 자체의 exit status와 섞이지 않아요. 이 명령으로 만든 대기는 *찾음*, *시간 초과*, *실패*를 서로 구분해요.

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

## 침묵이 숨는 곳

다섯 사례를 나란히 놓으면 구조가 같아요. 비어 있는 관찰이 하나 있고 주장은 그와 다른 곳에 기대야 해요.

| 상황 | 침묵의 모습 | 주장이 기댈 수 있는 것 |
| --- | --- | --- |
| Deploy 후 로그 기간 | 버그 패턴 0건 | 그 path에 들어온 traffic의 baseline 개수, 가능하면 수정 전 비율과 비교 |
| CI 없는 test suite | 빨간 build도 알림도 없음 | Suite를 돌리고 exit code 읽기 |
| 아무것도 출력하지 않은 hook | `git push`에서 hook 출력 없음 | 호출 자체. `--no-verify`는 pre-push hook을 건너뜀 |
| 출력만 하는 check script | 매번 찍히는 성공 줄 | Assert한 긍정적인 증거, 하나라도 빠지면 0이 아닌 종료 |
| Timeout으로 끝난 대기 | 기한까지 아무것도 못 찾음 | 따로 구분한 timeout exit code, 보고 전에 확인 |

## 이 방법을 쓸 때와 쓰지 않을 때

Baseline 확인은 이런 상황에서 제값을 해요.

- Deploy 후 검증 기간(24시간 gate, N주짜리 canary)을 닫을 때
- 간헐적인 버그 수정을 acceptance test할 때
- 수정이 이론에 머물러 있고 재현 방법도 없는 incident의 post-mortem을 쓸 때
- 특정 입력에서만 터지는 취약점에 security patch를 낼 때. 그 path를 건드린 공격자가 없었다면 조용한 로그는 아무 의미가 없어요.
- 다른 사람이 exit code를 보고 움직일 canary script나 acceptance script를 쓸 때

덜 중요한 경우는 두 가지예요.

- Unit test에서 항상 재현되는 **결정적인(deterministic) 버그 수정.** 제 생각에는 이때 코드 검증은 unit test가 맡아요. 다만 수정이 실제로 deploy됐는지까지 보여주지는 않아요.
- 알려진 자극을 알려진 일정에 보내는 **synthetic monitoring이 지키는 path.** Synthetic check가 버그를 일으키는 형태를 보낸다면 그 check가 실제로 돌았는지 확인한 뒤에 baseline으로 쓸 수 있어요.

## 실제로 어려운 이유

- **시간 압박.** *Gate 기간 지났고 알림도 없으니 닫자*는 판단은 맞을 때도 있고 성급할 때도 있어요. 시간에 쫓기면 성급하게 닫는 쪽으로 기울기 쉽고요. 그래서 저는 baseline 확인을 기억에 맡기기보다 gate 절차 자체에 넣어 두는 편이 낫다고 봐요.
- **Happy path만 도는 synthetic.** Happy path를 실행하는 synthetic check가 버그를 일으키는 path까지 꼭 실행하는 건 아니에요. Synthetic은 버그에 필요한 바로 그 형태를 보내야 해요.
- **Traffic이 적은 시스템.** 혼자 만드는 side project, 사용자가 몇 명뿐인 내부 도구, 업무 시간 밖에 도는 batch job은 어느 것도 24시간 안에 충분한 traffic을 보장하지 않아요. 선택지는 기간을 늘리거나 synthetic traffic을 넣거나 INCONCLUSIVE를 받아들이는 거예요. Google의 [SRE Workbook](https://sre.google/workbook/alerting-on-slos/#low-traffic-services-and-error-budget-alerting)도 traffic이 적은 서비스의 alerting을 다룬 절에서 같은 신호 부족 문제를 다뤄요. 거기서 내놓는 제안 중에 "실제 사용자에게서 오는 신호가 부족한 만큼 인공 traffic을 만들어 보완하라"는 것도 있어요.

## 정리

빈 결과에 담긴 건 실제로 일어난 일이 아니라 제가 관찰한 것이에요. 침묵을 통과로 치기 전에 저는 검사 대상이 실패할 기회가 있었다는 증거를 보고 싶어요. Path에 들어온 traffic, 실제로 돈 suite, 무엇이 실행됐는지 보여주는 호출, assert한 항목, 끝까지 마친 대기 같은 것들이요. 그런 증거가 없다면 솔직한 판정은 INCONCLUSIVE예요.

제가 기억해 두는 한 줄은 이거예요. Baseline으로 path가 실행됐다는 게 확인되기 전까지 0건은 *신호 없음*이에요.

## 참고 자료

- [git-push documentation: `--[no-]verify`](https://git-scm.com/docs/git-push#Documentation/git-push.txt---no-verify)
- [The Site Reliability Workbook: Alerting on SLOs, Low-Traffic Services and Error Budget Alerting](https://sre.google/workbook/alerting-on-slos/#low-traffic-services-and-error-budget-alerting)
- [timeout(1), Linux manual page (GNU coreutils)](https://man7.org/linux/man-pages/man1/timeout.1.html)
- [Argument from ignorance (Wikipedia)](https://en.wikipedia.org/wiki/Argument_from_ignorance), 이 오류 전반의 배경지식
