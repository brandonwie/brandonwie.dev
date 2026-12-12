---
title: Amplitude Export API Response Format
description: >-
  The Amplitude Export API returns data in a nested compression format that is
  easy to misunderstand — a ZIP holding a GZIP holding newline-delimited JSON.
date: 2026-01-27T00:00:00.000Z
updated: '2026-12-13'
tags:
  - backend
  - amplitude
  - api
  - data-format
category: backend
draft: false
lang: en
references:
  - url: 'https://amplitude.com/docs/apis/analytics/export'
    title: Amplitude Export API Documentation
    type: official
source_content_hash: 9b3c3169ef2f2f35438211b994eedd6cdd19db93f7a72ef91f3df9a329253fad
expanded: true
---

I ran into this while testing a backfill. The first two bytes of the Amplitude Export API response were `PK`. Passing that response straight to `gzip.decompress()` fails because the outer file is a ZIP archive. The gzip files are inside it.

A second mistake is harder to spot. Reading only `archive.namelist()[0]` can produce valid events while silently dropping the rest of the hour. The [Export API documentation](https://amplitude.com/docs/apis/analytics/export) says a single hour can contain several files.

## The misleading extension

Here’s a small example with two events. The filenames are illustrative.

```text
HTTP 200 → ZIP
├── project/10#0.json.gz → {"event_type":"open"}
└── project/10#1.json.gz → {"event_type":"save"}
```

If the first entry is a directory, it has no event data. If the first entry is the first gzip file, a reader that stops there sees `open` and misses `save`. The file signatures help identify which layer you’re looking at.

| Layer | First two bytes in this example |
| ----- | ------------------------------- |
| ZIP archive | `50 4B` (`PK`) |
| Gzip member | `1F 8B` |

## How to read the data correctly

Pass a downloaded ZIP path or a seekable binary file to this generator. It skips directories, opens every file and parses one JSON object per line. It never needs to hold all the uncompressed events in memory.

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

This example runs entirely in memory. It checks that the reader handles a directory followed by two compressed files.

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

A damaged member can fail after earlier rows have already been yielded. For a backfill, advance the checkpoint only after the whole archive has been read and the writes have succeeded. Make retries safe for any rows already written.

## Event structure

Each line in the decompressed output is a JSON object. Here are the key fields you'll typically work with, filled in with placeholder values:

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

The example uses `event_time` to describe when the event happened. Amplitude selects exports by `server_upload_time` in UTC. If an event happened at 09:58 and reached Amplitude at 10:02, fetch the 10:00 upload hour to get it.

## API endpoint

Both endpoints of the time range are inclusive. For the single hour starting at 10:00 UTC, set both parameters to `20260126T10`. Start the next request at `T11`.

```text
GET https://amplitude.com/api/2/export?start=20260126T10&end=20260126T10
```

## Error codes

| HTTP | What to check |
| ---- | ------------- |
| 200 | Validate the ZIP and read all its members. |
| 400 | Check required parameters and dates. For the 6 GB limit, narrow the time range. |
| 404 | Check the project and upload window. Recent events can take up to two hours to appear. |
| 429 | Reduce concurrency and retry with backoff. |
| 504 | Retry a smaller range. Keep the unfinished window in the backfill queue. |

If a single hour exceeds 6 GB, Amplitude recommends its [S3 export](https://amplitude.com/docs/data/destination-catalog/amazon-s3#run-a-manual-export).

## When to use this knowledge

The nested format applies to the Export API. Other integrations can deliver events in different formats. Check the response for the specific integration before reusing the reader.

## Takeaway

A successful parse tells you that one JSON object is valid. To check completeness, test a multi-file hour and verify that the backfill consumed every file before moving on.

- [Amplitude Export API documentation](https://amplitude.com/docs/apis/analytics/export)
