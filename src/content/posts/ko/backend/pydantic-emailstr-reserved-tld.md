---
title: 'pydantic `EmailStr`은 `.local`을 비롯한 special-use domain을 거부해요'
description: >-
  pydantic의 `EmailStr`은 검증을 email-validator에 맡기는데, email-validator는
  `.local`, `.test`, `.invalid`, `.localhost` 같은 special-use domain 주소를
  syntax error로 거부하고 `example.com`과 `.example`는 통과시켜요. 주소 여섯 개로
  해 본 test, fixture 주소 선택지, 그리고 이 실패를 "already exists"로 보고한 seed
  script를 정리했어요.
date: 2026-09-21T00:00:00.000Z
updated: '2026-12-10'
tags:
  - backend
  - python
  - transferable
category: backend
draft: false
lang: ko
source_lang: en
source_slug: pydantic-emailstr-reserved-tld
source_updated: '2026-12-10'
translation_date: '2026-12-10'
---

`demo@myapp.local` 같은 fixture 주소는 꽤 신중하게 고른 것처럼 보여요. `.local`은 실제 domain으로 파는 이름이 아니라 RFC가 따로 떼어 둔 이름이니까요. 그런데 pydantic의 `EmailStr`은 이 주소를 거부해요. 저는 기본 demo 주소에 `.local` domain을 쓰던 seed script에서 이걸 알게 됐어요. signup endpoint가 `422`로 응답하자 script는 user가 이미 있다고 보고했어요.

이 글에서는 `EmailStr`이 어떤 "예약된" domain을 거부하는지, 그 규칙이 어디에 있는지, 어떤 주소는 통과하는지, test data에는 어떤 선택지가 있는지 다뤄요. 글에 나온 예제는 Python 3.14.7, pydantic 2.14.4, email-validator 2.4.0에서 실행했어요(2026년 12월).

## "예약됨"이 한 가지 분류는 아니에요

placeholder로 쓰기 딱 좋아 보이는 이름은 RFC 두 개가 서로 다른 이유로 떼어 두었어요.

- [RFC 2606](https://www.rfc-editor.org/rfc/rfc2606)은 top-level domain 네 개를 예약해요. DNS 관련 코드를 test하는 `.test`, 문서용 `.example`, 한눈에 봐도 잘못된 이름에 쓰는 `.invalid`, loopback 주소를 가리키는 `.localhost`예요. 3절에서는 second-level 이름인 `example.com`, `example.net`, `example.org`도 예시용으로 예약해요.
- [RFC 6762](https://www.rfc-editor.org/rfc/rfc6762#section-3)는 `.local`을 Multicast DNS(mDNS)에 할당해요. mDNS는 일반적인 DNS 서버 없이 로컬 네트워크 안에서 DNS 형식의 query에 답하는 프로토콜이에요. `.local` 이름은 link-local이라서 쓰이는 네트워크 링크 안에서만 의미가 있어요.

seed file에 넣기에는 하나같이 안전한 placeholder처럼 보여요. 그런데 email 검증기는 이 이름을 한 묶음으로 보지 않아요.

## 거부는 어디서 나올까

`EmailStr`은 주소를 직접 검사하지 않아요. [pydantic의 `EmailStr` 문서](https://docs.pydantic.dev/latest/api/networks/#pydantic.networks.EmailStr)에 따르면 이 타입에는 선택 설치 패키지인 `email-validator`가 필요해요. [pydantic source](https://github.com/pydantic/pydantic/blob/84e14d21349f98ac68a3de7d0df7d8904f591b5f/pydantic/networks.py#L1356-L1412)를 보면 실제로 이렇게 호출해요.

```python
parts = email_validator.validate_email(email, check_deliverability=False)
```

호출이 예외를 던지면 pydantic은 라이브러리의 메시지를 `value is not a valid email address: {reason}` 형태로 감싸요. `check_deliverability=False` 인자는 글 뒷부분에서 다시 중요해져요. DNS 조회가 돌지 않으니 pydantic은 domain이 메일을 받을 수 있는지 한 번도 확인하지 않아요.

email-validator 안에서는 domain을 [`SPECIAL_USE_DOMAIN_NAMES`](https://github.com/JoshData/python-email-validator/blob/47b3a303b73bd3086cd40e0de9ccba93bc5d7153/email_validator/__init__.py#L47-L103)라는 목록과 비교해요. 목록에 붙은 주석은 이 목록을 IANA의 Special-Use Domain Names registry와 연결하고 항목마다 근거 RFC를 달아 둬요. email-validator 2.4.0에서 이 목록에 든 값은 `arpa`, `invalid`, `local`, `localhost`, `onion`, `test`예요. `example` 계열 항목(`example`, `example.com`, `example.net`, `example.org`)도 source에 있긴 하지만 주석 처리되어 있어요. RFC 6761이 애플리케이션에 이런 domain을 특별 취급하지 말라고 한다는 메모가 옆에 붙어 있어요.

[검사 코드](https://github.com/JoshData/python-email-validator/blob/47b3a303b73bd3086cd40e0de9ccba93bc5d7153/email_validator/syntax.py#L657-L668)는 목록 항목과 같거나 목록 항목으로 끝나는 domain을 거부하고 `EmailSyntaxError`를 던져요. 바로 옆 주석에는 왜 이 단계에서 거부하는지가 적혀 있어요. 일부 domain은 어차피 DNS deliverability 검사에서 떨어지겠지만 그 검사는 끌 수 있으니 처음부터 전부 거부한다는 설명이에요. `.local`은 목록 쪽 주석에 따로 설명이 있어요. 이 이름은 전역적인 정의가 없는데 라이브러리가 기대하는 건 전역으로 라우팅할 수 있는 주소라는 거예요.

`demo@myapp.local`은 형식만 보면 멀쩡한 주소예요. 그런데도 라이브러리는 special-use domain을 syntax error로 분류해요. 메시지 역시 주소 문법 규칙이 아니라 special-use 목록에서 나와요.

## 주소 여섯 개로 test해 보기

아래 script는 주소 여섯 개를 `EmailStr`로 세 가지 방식으로 검증해요. 기본 설정 그대로 한 번, email-validator의 전역 test environment 스위치를 켜고 한 번, 목록에서 `"local"`을 빼고 한 번이에요.

```python
# check_domains.py
import email_validator
from pydantic import BaseModel, EmailStr, ValidationError


class Signup(BaseModel):
    email: EmailStr


ADDRESSES = [
    "demo@myapp.local",
    "demo@myapp.test",
    "demo@myapp.invalid",
    "demo@myapp.localhost",
    "demo@example.com",
    "demo@myapp.example",
]


def check(label: str) -> None:
    print(f"== {label}")
    for address in ADDRESSES:
        try:
            Signup(email=address)
            print(f"  {address:22} ok")
        except ValidationError:
            print(f"  {address:22} rejected")


check("default")

email_validator.TEST_ENVIRONMENT = True
check("TEST_ENVIRONMENT = True")

email_validator.TEST_ENVIRONMENT = False
email_validator.SPECIAL_USE_DOMAIN_NAMES.remove("local")
check('"local" removed from SPECIAL_USE_DOMAIN_NAMES')
```

아래 출력은 uv로 실행한 결과예요. `pydantic[email]` extra를 붙이면 pydantic 옆에 email-validator도 함께 설치돼요.

```bash
uv run --no-project --with 'pydantic[email]' python check_domains.py
```

```text
== default
  demo@myapp.local       rejected
  demo@myapp.test        rejected
  demo@myapp.invalid     rejected
  demo@myapp.localhost   rejected
  demo@example.com       ok
  demo@myapp.example     ok
== TEST_ENVIRONMENT = True
  demo@myapp.local       rejected
  demo@myapp.test        ok
  demo@myapp.invalid     rejected
  demo@myapp.localhost   rejected
  demo@example.com       ok
  demo@myapp.example     ok
== "local" removed from SPECIAL_USE_DOMAIN_NAMES
  demo@myapp.local       ok
  demo@myapp.test        rejected
  demo@myapp.invalid     rejected
  demo@myapp.localhost   rejected
  demo@example.com       ok
  demo@myapp.example     ok
```

거부될 때는 매번 같은 메시지가 나와요.

```text
value is not a valid email address: The part after the @-sign is a special-use or reserved name that cannot be used with email.
```

같은 결과를 표로 정리하면 이래요.

| Domain        | 예약한 문서      | 기본값 | `TEST_ENVIRONMENT = True` | `"local"` 제거 |
| ------------- | ---------------- | ------ | ------------------------- | -------------- |
| `.local`      | RFC 6762 (mDNS)  | 거부   | 거부                      | 통과           |
| `.test`       | RFC 2606         | 거부   | 통과                      | 거부           |
| `.invalid`    | RFC 2606         | 거부   | 거부                      | 거부           |
| `.localhost`  | RFC 2606         | 거부   | 거부                      | 거부           |
| `example.com` | RFC 2606, 3절    | 통과   | 통과                      | 통과           |
| `.example`    | RFC 2606         | 통과   | 통과                      | 통과           |

눈에 띄는 줄이 두 개 있어요. 하나는 `.example`예요. RFC 2606이 `.test`, `.invalid`와 같은 목록에 넣어 예약했는데도 통과해요. 다른 하나는 test environment 스위치예요. 다시 허용하는 건 `.test`뿐이라서 스위치를 켜도 `.local`은 계속 거부돼요.

## 어떻게 드러났나

제 경우에는 seed 기본값만 이런 domain을 썼어요. 평소 request 경로에서는 그런 domain을 보내는 곳이 없었고요. 그래서 fixture 경로가 깨져도 제품 경로로는 드러나지 않았어요.

증상도 처음엔 엉뚱한 곳을 가리켰어요. 별도 변경으로 같은 signup endpoint에 필수 필드가 추가된 상태라서 첫 가설은 빠진 필드였어요. 필드를 채워 보내도 똑같이 `422`가 나왔고 `loc` 값은 달라져 있었어요. `loc`은 검증 오류마다 붙는 필드 경로예요. 두 원인을 가른 건 상태 코드가 아니라 response body에 담긴 `detail` 배열 전체였어요(검증 오류 하나에 항목 하나).

아래 실행에서 pydantic은 한 번의 검증 호출로 실패한 필드 두 개를 함께 보고했어요. request 하나가 두 가지 이유로 한꺼번에 실패할 수도 있다는 뜻이에요. 두 문제를 모두 가진 최소 model은 이래요.

```python
# signup_errors.py
from pydantic import BaseModel, EmailStr, ValidationError


class SignupRequest(BaseModel):
    email: EmailStr
    display_name: str


try:
    SignupRequest(email="demo@myapp.local")
except ValidationError as exc:
    for error in exc.errors():
        print(error["loc"], error["msg"])
```

같은 방식(`uv run --no-project --with 'pydantic[email]' python signup_errors.py`)으로 실행하면 오류마다 한 줄씩 출력해요.

```text
('email',) value is not a valid email address: The part after the @-sign is a special-use or reserved name that cannot be used with email.
('display_name',) Field required
```

상태 코드는 request가 실패했다는 사실만 알려 줘요. 왜 실패했는지는 목록에 문제마다 하나씩 담겨 있어요.

## test 주소 선택지

어느 길로 빠져나가든 대가가 따라요.

| 선택지                                                    | `EmailStr` 통과?                          | Trade-off                                                                                                  |
| --------------------------------------------------------- | ----------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| `example.com`, `example.net` 또는 `example.org`           | 통과. pydantic이 DNS 검사를 건너뛰기 때문 | email-validator README는 test에서 쓰지 말라고 권하고, DNS deliverability 검사를 켜면 라이브러리가 거부해요. |
| `name.test` + `email_validator.TEST_ENVIRONMENT = True`    | 통과                                      | `EmailStr`은 `test_environment` 인자를 넘기지 않아서 전역 스위치를 써야 해요. process 안의 모든 호출이 바뀌고, 다시 허용되는 건 `.test`뿐이에요. |
| `SPECIAL_USE_DOMAIN_NAMES`에서 `"local"` 제거               | `.local`은 통과                           | process 전체에서 라이브러리의 목록을 고치는 셈이라 `.local`로 들어오는 실제 user 입력도 통과해요.          |
| 일반 `str` + 필요한 곳에서 명시적으로 검사                 | 통과                                      | 필드가 `EmailStr` 검증을 잃고, 대신할 검사는 직접 작성하고 유지해야 하는 코드가 돼요.                       |

[email-validator README](https://github.com/JoshData/python-email-validator#test-addresses)는 첫 번째 줄을 두고 분명하게 말해요. `example.com`, `example.net`, `example.org`는 목록에 없으니 "쓸 수는 있지만 쓰지 않는 게 좋다(you can, but shouldn't, use them)"고 해요. 이 domain은 문서용으로 예약되어 있어서 test에서 메일을 보내도 실제 사람에게 닿지 않는다고 덧붙여요. 메일을 받지 않는 domain이라 DNS 기반 deliverability 검사를 켜면 라이브러리가 거부한다는 설명도 있어요. 대신 직접 가진 domain 이름이나 `@test`, `@myname.test`를 권해요. `.test` 형태를 쓰려면 README가 꼽은 스위치 세 가지 중 하나가 필요해요. `test_environment` 인자, 전역 `TEST_ENVIRONMENT`, 아니면 목록에서 `test`를 빼는 방법이에요.

제가 고른 해결책은 첫 번째 줄이에요. 목록에 없는 문서용 domain을 seed 기본값으로 쓰는 거예요.

```python
DEMO_EMAIL = "demo@example.com"  # RFC 2606 example domain; not on the special-use list
```

pydantic에서는 deliverability 검사가 아예 돌지 않으니 이 주소도 통과해요. README가 짚는 trade-off가 바로 이 지점이에요. `example.com`은 deliverability 검사가 계속 꺼져 있어야 하고, `.test`는 전역 스위치가 test 실행 때만 켜져 있어야 해요.

## 더 큰 bug: 자기 실패를 숨기는 seed script

`.local` 기본값은 한 줄만 고치면 돼요. 더 큰 문제는 seed script였어요. `422`를 "already exists"라고 보고했거든요. 이런 출력은 성공과 구분이 안 돼요. 이번 실패만이 아니라 같은 호출에서 나중에 생길 실패까지 전부 가려요.

seed 단계가 스스로를 idempotent하다고(다시 실행해도 안전하다고) 보기 전에 상태 코드와 body를 함께 확인하는 방법이 있어요. 아래 코드는 그 모양을 대략 잡아 본 sketch예요.

```python
# Sketch, not a drop-in: `client` is the seed script's HTTP client, and
# is_duplicate_user() is however your API reports an existing user.
response = client.post("/signup", json={"email": DEMO_EMAIL, "display_name": "Demo"})

if 200 <= response.status_code < 300:
    print("demo user created")
elif is_duplicate_user(response):  # checks the status code and the body
    print("demo user already exists")
else:
    raise SystemExit(f"seed failed: {response.status_code} {response.text}")
```

제가 보기에 이 규칙이 영향을 미치는 범위(blast radius)는 fixture, seed, factory예요. 따로 test가 없는 경우가 많고, 누군가 onboarding 때 한 번 돌려 보면서 실패는 자기 실수려니 여기는 일이 잦은 코드 경로죠.

## 해당하는 경우

pydantic의 `EmailStr`을 쓰면서 email 주소가 들어간 seed data, test factory, 로컬 개발용 기본값을 함께 두는 Python 서비스라면 해당돼요.

다음 두 경우에는 해당하지 않아요.

- fixture가 이미 `email_validator.TEST_ENVIRONMENT`를 켠 상태로 `@name.test`를 쓰는 경우. 스위치는 `.test`만 다시 허용할 뿐 `.local`까지 살려 주지는 않아요.
- 필드가 email 검증 없는 일반 `str`이라서 아무것도 거부하지 않는 경우.

## 정리

`EmailStr`은 "예약된" domain을 두 그룹으로 나눠요. `.local`, `.test`, `.invalid`, `.localhost`는 email-validator의 special-use 목록 때문에 syntax error로 실패해요. `example.com`과 `.example`는 통과하는데 이 둘을 거부했을 DNS 검사를 pydantic이 건너뛰기 때문이에요. 실패를 "already exists"로 보고하는 seed script는 그 실패를 숨기고, 같은 호출에서 이후에 생길 실패까지 모두 숨겨요.

## 참고 자료

- [python-email-validator README: Test addresses](https://github.com/JoshData/python-email-validator#test-addresses)
- [python-email-validator source: SPECIAL_USE_DOMAIN_NAMES](https://github.com/JoshData/python-email-validator/blob/47b3a303b73bd3086cd40e0de9ccba93bc5d7153/email_validator/__init__.py#L47-L103)
- [python-email-validator source: special-use domain check](https://github.com/JoshData/python-email-validator/blob/47b3a303b73bd3086cd40e0de9ccba93bc5d7153/email_validator/syntax.py#L657-L668)
- [pydantic source: networks.validate_email](https://github.com/pydantic/pydantic/blob/84e14d21349f98ac68a3de7d0df7d8904f591b5f/pydantic/networks.py#L1356-L1412)
- [pydantic: EmailStr](https://docs.pydantic.dev/latest/api/networks/#pydantic.networks.EmailStr)
- [RFC 2606: Reserved Top Level DNS Names](https://www.rfc-editor.org/rfc/rfc2606)
- [RFC 6762: Multicast DNS (.local is link-local)](https://www.rfc-editor.org/rfc/rfc6762#section-3)
