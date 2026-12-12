---
title: Amplitude Export API 응답 형식
description: Amplitude Export API는 오해하기 쉬운 중첩 압축 형식으로 데이터를 반환해요
date: 2026-01-27T00:00:00.000Z
updated: '2026-12-13'
tags:
  - backend
  - amplitude
  - api
  - data-format
category: backend
draft: false
lang: ko
source_lang: en
source_slug: amplitude-export-api-format
source_updated: '2026-12-13'
translation_date: '2026-02-12'
references:
  - url: 'https://amplitude.com/docs/apis/analytics/export'
    title: Amplitude Export API Documentation
    type: official
---

백필 작업을 테스트하다가 Amplitude Export API 응답의 첫 두 바이트가 `PK`인 걸 확인했어요. 이 응답을 그대로 `gzip.decompress()`에 넘기면 실패해요. 바깥쪽은 ZIP 아카이브이고, 그 안에 gzip 파일이 들어 있기 때문이에요.

더 알아채기 어려운 실수는 `archive.namelist()[0]`만 읽는 거예요. [Export API 문서](https://amplitude.com/docs/apis/analytics/export)에 따르면 한 시간 분량의 이벤트도 여러 파일로 나뉠 수 있어요. 첫 파일에서 정상적인 데이터가 나오더라도 나머지 이벤트를 놓칠 수 있죠.

## 오해를 유발하는 확장자

이벤트 두 개가 각각 다른 파일에 담긴 예시예요. 파일 이름은 설명을 위해 단순화했어요.

```text
HTTP 200 → ZIP
├── project/10#0.json.gz → {"event_type":"open"}
└── project/10#1.json.gz → {"event_type":"save"}
```

첫 항목이 디렉터리라면 읽을 이벤트가 없어요. 첫 항목이 gzip 파일이라도 거기서 멈추면 `open`만 읽고 `save`를 놓쳐요. 각 단계에서 어떤 파일을 읽고 있는지는 첫 두 바이트로 확인할 수 있어요.

## 형식 식별 방법

| 구분 | 이 예시의 첫 두 바이트 |
| ---- | ---------------------- |
| ZIP 아카이브 | `50 4B` (`PK`) |
| 내부 gzip 파일 | `1F 8B` |

## Amplitude Export 파일 읽기

아래 제너레이터에 내려받은 ZIP 파일의 경로나 읽기 위치를 옮길 수 있는 바이너리 파일을 넘겨요. 디렉터리는 건너뛰고 파일을 하나씩 열어 한 줄에 JSON 객체 하나를 읽어요. 압축을 푼 이벤트 전체를 메모리에 올릴 필요가 없어요.

```python
import gzip
import json
import zipfile


def read_amplitude_export(source):
    with zipfile.ZipFile(source) as archive:
        for member in archive.infolist():
            if member.is_dir():
                continue
            with archive.open(member) as data:
                with gzip.open(data, "rt", encoding="utf-8") as lines:
                    for line in lines:
                        if line.strip():
                            yield json.loads(line)
```

이 코드는 메모리에서 바로 실행할 수 있어요. 디렉터리 뒤에 압축 파일이 두 개 있을 때 두 이벤트를 모두 읽는지 확인해요.

```python
from io import BytesIO

sample = BytesIO()
with zipfile.ZipFile(sample, "w") as z:
    z.writestr("project/", b"")
    for part, event in enumerate(["open", "save"]):
        row = json.dumps({"event_type": event}) + "\n"
        z.writestr(f"project/10#{part}.json.gz", gzip.compress(row.encode()))

sample.seek(0)
assert [e["event_type"] for e in read_amplitude_export(sample)] == ["open", "save"]
```

앞쪽 이벤트를 읽은 뒤에 손상된 파일을 만나면 처리가 중간에 멈출 수 있어요. 백필할 때는 아카이브를 끝까지 읽고 저장을 마친 뒤에만 체크포인트를 갱신해요. 재시도할 때 이미 저장한 이벤트가 중복되지 않도록 처리해야 해요.

## 이벤트 구조

압축 해제된 출력의 각 줄은 하나의 이벤트를 나타내는 JSON 객체예요. 값은
placeholder로 채웠어요:

```json
{
  "event_type": "session_end",
  "event_time": "2026-01-26 04:23:35.379000",
  "user_id": "user@example.com",
  "device_id": "00000000-0000-4000-8000-000000000000",
  "platform": "Web",
  "country": "South Korea",
  "city": "Seoul",
  "event_properties": {},
  "user_properties": {
    "utm_source": "newsletter"
  }
}
```

예시에서 `event_time`은 이벤트가 발생한 시각이에요. Amplitude가 내보낼 이벤트를 고르는 기준은 UTC 기준 서버 업로드 시각인 `server_upload_time`이에요. 09시 58분에 발생한 이벤트가 10시 2분에 도착했다면 10시 구간을 조회해야 해요.

## API 엔드포인트

시작 시간과 종료 시간이 모두 조회 범위에 포함돼요. UTC 기준 오전 10시부터 한 시간만 조회하려면 두 매개변수를 모두 `20260126T10`으로 지정해요. 다음 요청은 `T11`부터 시작하면 돼요.

```text
GET https://amplitude.com/api/2/export?start=20260126T10&end=20260126T10
```

## 에러 코드

| HTTP | 확인할 내용 |
| ---- | ----------- |
| 200 | ZIP 파일이 정상인지 확인하고 내부 파일을 모두 읽어요. |
| 400 | 필수 매개변수와 날짜 형식을 확인해요. 6 GB 제한을 초과했다면 조회 범위를 줄여요. |
| 404 | 프로젝트와 업로드 시간대를 확인해요. 최근 이벤트가 반영되기까지 최대 두 시간이 걸릴 수 있어요. |
| 429 | 동시 요청 수를 줄이고 대기 시간을 늘려 가며 재시도해요. |
| 504 | 시간 범위를 줄여 다시 요청해요. 처리를 마치지 못한 구간은 백필 대기열에 남겨 둬요. |

한 시간 분량만 해도 6 GB가 넘는 경우 Amplitude는 [S3 내보내기](https://amplitude.com/docs/data/destination-catalog/amazon-s3#run-a-manual-export)를 권장해요.

## 이 지식을 사용할 때

이 중첩 형식은 Export API에 적용돼요. 다른 연동 서비스는 이벤트를 다른 형식으로 전달할 수 있어요.

## 적용되지 않는 경우

SDK나 데이터 웨어하우스 연동에도 같은 형식을 가정하면 파일을 잘못 읽을 수 있어요. 위 코드를 재사용하기 전에 해당 서비스의 응답 형식을 확인해요.

## 핵심 요약

JSON 객체 하나를 정상적으로 읽고도 다른 파일의 이벤트를 놓칠 수 있어요. 한 시간 분량이 여러 파일로 나뉜 예시로 테스트하고, 다음 구간으로 넘어가기 전에 모든 파일을 처리했는지 확인해요.

- [Amplitude Export API 문서](https://amplitude.com/docs/apis/analytics/export)
