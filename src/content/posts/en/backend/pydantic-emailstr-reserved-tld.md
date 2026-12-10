---
title: pydantic `EmailStr` rejects `.local` and other special-use domains
description: >-
  pydantic's `EmailStr` hands validation to email-validator, which rejects
  addresses on special-use domains such as `.local`, `.test`, `.invalid` and
  `.localhost` as a syntax error, while `example.com` and `.example` pass. A
  six-address test, the options for fixture addresses, and the seed script that
  reported the failure as "already exists".
date: 2026-09-21T00:00:00.000Z
updated: '2026-12-10'
tags:
  - backend
  - python
  - transferable
category: backend
draft: false
lang: en
expanded: true
references:
  - url: 'https://github.com/JoshData/python-email-validator#test-addresses'
    title: python-email-validator README — Test addresses
    type: official
  - url: >-
      https://github.com/JoshData/python-email-validator/blob/47b3a303b73bd3086cd40e0de9ccba93bc5d7153/email_validator/__init__.py#L47-L103
    title: python-email-validator source — SPECIAL_USE_DOMAIN_NAMES
    type: authoritative
  - url: >-
      https://github.com/JoshData/python-email-validator/blob/47b3a303b73bd3086cd40e0de9ccba93bc5d7153/email_validator/syntax.py#L657-L668
    title: python-email-validator source — special-use domain check
    type: authoritative
  - url: >-
      https://github.com/pydantic/pydantic/blob/84e14d21349f98ac68a3de7d0df7d8904f591b5f/pydantic/networks.py#L1356-L1412
    title: pydantic source — networks.validate_email
    type: authoritative
  - url: 'https://docs.pydantic.dev/latest/api/networks/#pydantic.networks.EmailStr'
    title: pydantic — EmailStr
    type: official
  - url: 'https://www.rfc-editor.org/rfc/rfc2606'
    title: RFC 2606 — Reserved Top Level DNS Names
    type: official
  - url: 'https://www.rfc-editor.org/rfc/rfc6762#section-3'
    title: RFC 6762 — Multicast DNS (.local is link-local)
    type: official
source_content_hash: 49ecb691c2fa7caf6f545ff96ad8443addefa9f9a5cd81007ac5733e3e3bda19
---

A fixture address such as `demo@myapp.local` reads like the careful choice: an RFC sets `.local` aside instead of selling it as a real domain. pydantic's `EmailStr` rejects it. I found this through a seed script whose default demo address used a `.local` domain. The signup endpoint answered with a `422`, and the script reported that as the user already existing.

This post covers which "reserved" domains `EmailStr` refuses, where that rule lives, which addresses pass, and the options for test data. The examples in this post ran on Python 3.14.7 with pydantic 2.14.4 and email-validator 2.4.0 (December 2026).

## "Reserved" is not one category

Two RFCs set aside the names that look like natural placeholders, for different reasons:

- [RFC 2606](https://www.rfc-editor.org/rfc/rfc2606) reserves four top-level domains: `.test` for testing DNS code, `.example` for documentation, `.invalid` for names that are invalid at a glance, and `.localhost` for the loopback address. Its Section 3 also reserves the second-level names `example.com`, `example.net` and `example.org` for examples.
- [RFC 6762](https://www.rfc-editor.org/rfc/rfc6762#section-3) gives `.local` to Multicast DNS (mDNS), the protocol that answers DNS-style queries on the local network without a conventional DNS server. A `.local` name is link-local: it has meaning only on the network link where it is used.

Each of these reads as a safe placeholder in a seed file. The email validator does not treat them as one group.

## Where the rejection comes from

`EmailStr` does not check the address itself. The [pydantic docs for `EmailStr`](https://docs.pydantic.dev/latest/api/networks/#pydantic.networks.EmailStr) say the type needs the optional `email-validator` package. The [pydantic source](https://github.com/pydantic/pydantic/blob/84e14d21349f98ac68a3de7d0df7d8904f591b5f/pydantic/networks.py#L1356-L1412) shows the call it makes:

```python
parts = email_validator.validate_email(email, check_deliverability=False)
```

When that call raises, pydantic wraps the library's message as `value is not a valid email address: {reason}`. The `check_deliverability=False` argument matters later in this post: no DNS lookup runs, so pydantic never asks whether the domain can receive mail.

Inside email-validator, the domain is compared with a list named [`SPECIAL_USE_DOMAIN_NAMES`](https://github.com/JoshData/python-email-validator/blob/47b3a303b73bd3086cd40e0de9ccba93bc5d7153/email_validator/__init__.py#L47-L103). Its comments tie the list to IANA's Special-Use Domain Names registry and give the RFC behind each entry. In email-validator 2.4.0 the list holds `arpa`, `invalid`, `local`, `localhost`, `onion` and `test`. The `example` entries (`example`, `example.com`, `example.net`, `example.org`) are in the source but commented out, with a note that RFC 6761 tells applications not to treat those domains as special.

The [check itself](https://github.com/JoshData/python-email-validator/blob/47b3a303b73bd3086cd40e0de9ccba93bc5d7153/email_validator/syntax.py#L657-L668) rejects a domain that equals a list entry or ends in one, and raises `EmailSyntaxError`. A comment beside it explains the timing: some of these domains would fail a DNS deliverability check anyway, but that check can be turned off, so the library rejects them all up front. For `.local`, the comment on the list says the name has no global definition, and the library expects addresses that can be routed globally.

So `demo@myapp.local` is well formed. The library still classes the special-use domain as a syntax error, and the message comes from the special-use list, not from the rules for address syntax.

## A six-address test

The script below validates six addresses through `EmailStr` three ways: with the defaults, with email-validator's global test-environment switch on, and with `"local"` removed from the list.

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

The output below comes from running it with uv, with the `pydantic[email]` extra installing email-validator next to pydantic:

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

Every rejection carries the same message:

```text
value is not a valid email address: The part after the @-sign is a special-use or reserved name that cannot be used with email.
```

The same results as a table:

| Domain        | Set aside by     | Default  | `TEST_ENVIRONMENT = True` | `"local"` removed |
| ------------- | ---------------- | -------- | ------------------------- | ----------------- |
| `.local`      | RFC 6762 (mDNS)  | rejected | rejected                  | ok                |
| `.test`       | RFC 2606         | rejected | ok                        | rejected          |
| `.invalid`    | RFC 2606         | rejected | rejected                  | rejected          |
| `.localhost`  | RFC 2606         | rejected | rejected                  | rejected          |
| `example.com` | RFC 2606, sec. 3 | ok       | ok                        | ok                |
| `.example`    | RFC 2606         | ok       | ok                        | ok                |

Two rows stand out. `.example` passes, though RFC 2606 reserves it in the same list as `.test` and `.invalid`. And the test-environment switch re-allows `.test` and nothing else: `.local` stays rejected with it on.

## How it showed up

In my case only the seed default used such a domain. Nothing in the normal request path sent one, so the fixture path broke in a way the product path did not reveal.

The symptom also pointed somewhere else first. A separate change had added required fields to the same signup endpoint, so the first hypothesis was the missing fields. Sending them produced the same `422`, with a different `loc`, the field path that each validation error carries. What separated the two causes was the full `detail` array in the response body (one entry per validation error), not the status code.

In the run below, pydantic reported both failing fields from one validation call, so one request can fail for both reasons at once. A minimal model with both problems:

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

Run the same way (`uv run --no-project --with 'pydantic[email]' python signup_errors.py`), it prints one line per error:

```text
('email',) value is not a valid email address: The part after the @-sign is a special-use or reserved name that cannot be used with email.
('display_name',) Field required
```

The status code says only that the request failed; the list says why, with one entry per problem.

## Options for test addresses

Each way out has a cost:

| Option                                                    | Passes `EmailStr`?                       | Trade-off                                                                                                                                                                   |
| --------------------------------------------------------- | ---------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `example.com`, `example.net` or `example.org`             | Yes, because pydantic skips the DNS check | The email-validator README discourages them in tests, and the library rejects them when its DNS deliverability check is on.                                                  |
| `name.test` plus `email_validator.TEST_ENVIRONMENT = True` | Yes                                      | `EmailStr` passes no `test_environment` argument, so this is the global switch: it changes every call in the process, and it re-allows `.test` only.                       |
| Remove `"local"` from `SPECIAL_USE_DOMAIN_NAMES`          | Yes, for `.local`                        | It edits the library's list for the whole process, so real user input on `.local` passes too.                                                                               |
| Plain `str` plus an explicit check where it matters       | Yes                                      | The field loses `EmailStr` validation, and the replacement check is code to write and keep.                                                                                 |

The [email-validator README](https://github.com/JoshData/python-email-validator#test-addresses) is direct about the first row. It says `example.com`, `example.net` and `example.org` are not on its list, so "you can, but shouldn't, use them". It adds that these domains are reserved for documentation, so a test cannot mail a real person at them, and that the library rejects them when DNS-based deliverability checks are on, because they accept no mail. It suggests your own domain name, `@test` or `@myname.test` instead. The `.test` forms need one of the three switches it lists: the `test_environment` argument, the global `TEST_ENVIRONMENT`, or removing `test` from the list.

The fix I settled on is the first row: a seed default on a documentation domain that is not on the list.

```python
DEMO_EMAIL = "demo@example.com"  # RFC 2606 example domain; not on the special-use list
```

Under pydantic this passes because the deliverability check never runs. That is the trade-off the README points at: `example.com` depends on the deliverability check staying off, while `.test` depends on a global switch staying on in test runs only.

## The bigger bug: a seed script that hides its own failure

The `.local` default is a one-line change. The seed script was the larger problem: it reported a `422` as "already exists". Output like that cannot be told apart from success, and it hides every later failure of that call, not only this one.

A seed step can match on the status code and the body before it calls itself idempotent, meaning safe to run again. The block below is a sketch of that shape:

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

As I see it, the blast radius of this rule is fixtures, seeds and factories: code paths that often have no test of their own, and that someone often runs once, at onboarding, assuming any failure is their own mistake.

## When this applies

It applies to a Python service that uses pydantic with `EmailStr` and ships seed data, test factories or local-dev defaults that contain an email address.

It does not apply in two cases:

- Fixtures already use `@name.test` with `email_validator.TEST_ENVIRONMENT` on. That switch re-allows only `.test`; it does not rescue `.local`.
- The field is a plain `str` with no email validation, so nothing rejects anything.

## Takeaway

`EmailStr` splits "reserved" domains into two groups. `.local`, `.test`, `.invalid` and `.localhost` fail as a syntax error from email-validator's special-use list. `example.com` and `.example` pass, because pydantic skips the DNS check that would reject them. A seed script that reports that failure as "already exists" hides it, along with every later failure of the same call.

## References

- [python-email-validator README: Test addresses](https://github.com/JoshData/python-email-validator#test-addresses)
- [python-email-validator source: SPECIAL_USE_DOMAIN_NAMES](https://github.com/JoshData/python-email-validator/blob/47b3a303b73bd3086cd40e0de9ccba93bc5d7153/email_validator/__init__.py#L47-L103)
- [python-email-validator source: special-use domain check](https://github.com/JoshData/python-email-validator/blob/47b3a303b73bd3086cd40e0de9ccba93bc5d7153/email_validator/syntax.py#L657-L668)
- [pydantic source: networks.validate_email](https://github.com/pydantic/pydantic/blob/84e14d21349f98ac68a3de7d0df7d8904f591b5f/pydantic/networks.py#L1356-L1412)
- [pydantic: EmailStr](https://docs.pydantic.dev/latest/api/networks/#pydantic.networks.EmailStr)
- [RFC 2606: Reserved Top Level DNS Names](https://www.rfc-editor.org/rfc/rfc2606)
- [RFC 6762: Multicast DNS (.local is link-local)](https://www.rfc-editor.org/rfc/rfc6762#section-3)
