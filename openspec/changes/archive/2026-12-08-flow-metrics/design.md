# Design: flow-metrics

## Context
Checked on 2026-12-07 on `main` (after `shared-clients-and-timeouts` and `assistant-structure`). Every route already ends in `flow(name, **fields)` (`backend/app/config.py`): `tts`, `cloud`, `strip`, `ocr`, `agent`, `stt`, `stt-stream`. A middleware writes `http METHOD PATH STATUS Nms` for every `/api` request, the browser sends its own entries to `/api/log` (stages `turn`, `speak`, `label`, `speech`, `camera`, `ocr-load`), and `fewer-calls-core-flow` already puts call counts and waits per route on the `turn` entry. What is missing: `ms`, units and cost on the `flow=` lines; one name for the outcome; per-field label results and the count result in the browser log; a saved report; a remote sink. Recall, F1, accuracy and a confusion matrix need labelled examples and are left out by decision (user, 2026-12-07); the model's per-class results are logged instead.

## Design decisions

### 1. Extend `flow()`, do not add a second line
- **Status:** Agreed (user, 2026-12-07: "things look fine ... do dev")
- **Plain English:** The existing `flow=` lines already carry each call's text and reply. They gain the time taken, the outcome, the units billed and the cost. The line format stays `flow=<name> {json}`, so nothing that reads it breaks.
- **Pseudo-technical:** `flow(name, meter=None, **fields)`: with a meter, adds `ms`, units, `cost`, `currency`, `cost_source`; adds `outcome = "error" if fields.get("error") else "ok"` unless the caller set one (`stt-stream` sets `closed`).

### 2. A meter per call, filled by the adapters
- **Status:** Agreed
- **Plain English:** The code that knows what a call used (the tokens a model reports, the characters spoken, the images sent) says so at the place it makes the call. A small meter collects it and the route writes it on the line. Adapters do not change their return values.
- **Pseudo-technical:** `metrics.py`: `meter(rate)` starts the clock, stores a `Meter` in a `ContextVar`, returns it; `note(model=None, cost=None, **units)` adds to the current meter (no-op without one); `Meter.fields()` -> `{ms, ...units, cost, currency, cost_source}` with `cost = reported or sum(units[u] * price / per)` from `rates.json`. Routes: `m = meter("sarvam-tts"); ...; flow("tts", meter=m, ...)`. Adapters call `note`: `ask_sarvam` (`tokens_in`, `tokens_out` from `usage`), `ask_openrouter` (`tokens_*`, `cost` from `usage.cost`), the TTS call (`characters`), `read_with_google` (`images`), `infer_strip` and `sam3_segment` (`images=1`), the STT stream (`seconds`).

### 3. Cost: provider figure first, else a rate table
- **Status:** Agreed (user, 2026-12-07)
- **Plain English:** If a provider sends the cost (OpenRouter does) that is used. Otherwise the units are multiplied by a rate in `backend/app/rates.json`. Rates were checked online on 2026-12-07; each entry keeps its source and date. They are list prices: free tiers and plan credits are not modelled.
- **Pseudo-technical:** rate = `{currency, units: {unit: [price, per]}, source, checked, unverified?}`.

| Rate key | Used by | Units | Price | Source |
|---|---|---|---|---|
| `sarvam-stt` | speech to text | seconds | INR 30 per 3,600 | docs.sarvam.ai/api/pricing (per second, rounded up per request) |
| `sarvam-tts` | `bulbul:v3` voice | characters | INR 30 per 10,000 | docs.sarvam.ai/api/pricing (v2 is 15) |
| `sarvam-chat` | `sarvam-105b-conversations` | tokens_in, tokens_out | INR 4 and INR 16 per 1,000,000 | docs.sarvam.ai/api/pricing; **unverified**: another Sarvam page lists INR 10 and 25, and one says free |
| `google-vision` | text reading | images | USD 1.50 per 1,000 | cloud.google.com/vision/pricing (first 1,000 a month free, not modelled) |
| `roboflow-model` | trained strip model | images | 0.118405 credits per 1,000 | the model's Roboflow page; a credit is USD 4 prepaid, 6 on demand |
| `roboflow-sam3` | SAM 3 | images | 0.5 credits per 1,000 | docs.roboflow.com/deploy/serverless-hosted-api-v2/pricing; billing per image or by execution time is unconfirmed for this account |
| `openrouter` | cloud model | reported | `usage.cost` | openrouter.ai/docs/guides/administration/usage-accounting (free models report 0) |

### 4. Per-class results, not scores
- **Status:** Agreed (user, 2026-12-07: "skip f1, recall for now ... the model's response, its label count results per class")
- **Plain English:** Without labelled examples the app cannot say how right it was, so it records what it found, per class, to be compared later. The strip line already has `full`, `empty` and `count` (and, with the pill-count change, kept and dropped confidences). The browser records the label fields it found and the ones it did not, and what each count came to.
- **Pseudo-technical:** browser `label` entry detail gains `found: [field...]`, `missing: [field...]` over the fields of `keyOf` (`web/js/core/label.js`); a new `count` entry from `assistant.count()`: `{count, empty, strips}`, `outcome` error when none.

### 5. The report runs on the host and takes its directory from `.env`
- **Status:** Agreed (user, 2026-12-07: the directory is set in `.env`, not hardcoded)
- **Plain English:** The container cannot write to a folder in the user's Documents. A small script on the machine reads the Docker log and writes the report where `.env` says. Python standard library only.
- **Pseudo-technical:** `scripts/log-report.py [--from-file F] [--dir D] [--since 2h]`: `docker compose logs --no-log-prefix backend` -> parse `flow=NAME {json}`, `browser {json}`, `http M P S Nms` (timestamp = the line's first two fields) -> `<dir>/<YYYY-MM-DD>/raw.jsonl` and `report.md`; `dir = --dir or LOG_REPORT_DIR from ./.env or the environment`, `~` expanded; no default path in the script (it stops with a message if none is set).

### 6. Sinks are adapters, off by default
- **Status:** Agreed
- **Plain English:** Docker stays. A remote syslog can be added later by setting two lines in `.env`; nothing else changes.
- **Pseudo-technical:** `SINKS = {"docker": no-op (stdout always on), "syslog": SysLogHandler((host, port))}` in `config.py`, built at start from `LOG_SINKS`; unknown names warn once (the `warned` set), a builder that raises is caught and warned. Python logging does not raise from a failing handler, so a call never fails.

## High-level architecture flow
```text
route -> meter(rate) -> adapter call -> note(units, cost) -> flow(name, meter=m, **fields)
                                                              | one line: flow=<name> {ms, outcome, error, units, cost, ...}
                                      stdout (Docker)  <------+------> syslog (LOG_SINKS=docker,syslog)
browser stages (label, count, turn) -> /api/log -> "browser {json}" lines -> same sinks
host: scripts/log-report.py -> docker compose logs -> <LOG_REPORT_DIR>/<date>/{raw.jsonl, report.md}
```

## Low-level component design
| Component | Responsibility | Interaction |
|---|---|---|
| `backend/app/metrics.py` | `meter`, `note`, `Meter.fields`, rates | `ContextVar`, `rates.json` |
| `backend/app/rates.json` | prices, sources, check dates | read once at import |
| `backend/app/config.py` | `flow(..., meter=)`, `outcome`, sinks | `logging` |
| `agent.py`, `cloud.py`, `tts.py`, `ocr.py`, `speech.py`, `strips.py` | open a meter, `note` their units, pass the meter to `flow` | `metrics` |
| `web/js/core/label-session.js`, `assistant.js` | `found`/`missing` on `label`; the `count` entry | `ports.log` |
| `scripts/log-report.py` | parse, summarise, write files | `docker compose logs`, `.env` |

## Data contracts
```text
flow line: flow=<name> {..existing fields.., "ms": 412, "outcome": "ok"|"error"|"closed", "error"?: code,
                        "tokens_in"?, "tokens_out"?, "characters"?, "seconds"?, "images"?,
                        "cost"?: number, "currency"?: "INR"|"USD"|"credits",
                        "cost_source": "reported"|"rate"|"rate_unverified"|"none"}
browser label detail: {..., "found": ["name","expiry"], "missing": ["batch"]}
browser count entry:  {stage: "count", outcome, detail: {count, empty, strips}}
.env: LOG_REPORT_DIR=~/Documents/VoAI/logs   LOG_SINKS=docker   LOG_SYSLOG_ADDRESS=
report.md: one row per flow: calls | ok % | p50 ms | p95 ms | errors by code | units | cost by currency
```

## Tool schemas
None. No new route. `/api/log` accepts the new `count` stage and the new `label` detail fields as it is (any stage name, up to 20 detail fields).

## Agent flow
Unchanged. The conversation agent's tool call (`action`) is already on the `agent` line.

## Open decisions
- The Sarvam chat rate is unverified (sources conflict). Cost for the `agent` flow is marked `rate_unverified` until confirmed in the Sarvam dashboard.
- Google's monthly free units and Roboflow plan credits are not modelled; costs are list prices.
- The intent a turn was routed to is not logged: it is not exposed outside the assistant. Add it if wanted.
- Recall, F1, accuracy and the confusion matrix are left for when labelled sets are chosen.

## Risks
- A rate changes: the table carries its check date, so the report shows how old each rate is.
- `ContextVar` use: a meter is opened in the route and read in the same task. A call made in a background task would not report; none exists today.
- Syslog over UDP loses lines silently; it is meant as a mirror, with Docker the record.
