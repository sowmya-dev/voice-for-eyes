# Design: log-streams

## Context
Checked on 2026-12-07 on branch `logging` (flow-metrics, PR #34). All lines go through one logger, `voai` (`backend/app/config.py`), formatted `time LEVEL message`. The messages are `flow=<name> {json}` (routes), `browser {json}` (`logs.py`), `http METHOD PATH STATUS Nms` (middleware in `main.py`, every `/api/` request, including the status polls) and `health ...` / warnings (`health.py`, `config.py`). Docker has one output, so the streams are tags on lines, not separate containers or files; the remote sink and the report are where they split.

## Design decisions

### 1. Three child loggers, the stream shown by the formatter
- **Status:** Agreed (user, 2026-12-08)
- **Plain English:** Service calls, the browser's entries and everything else each get their own logger, and the line format shows which. The text of each message does not change, so `flow=tts {...}` and `browser {...}` still read the same and nothing that matches them breaks.
- **Pseudo-technical:** `flow_log = getLogger("voai.flow")`, `app_log = getLogger("voai.app")`; `log` stays `voai` and means system. A `Stream` formatter sets `stream` from the record's logger name (`flow`, `app`, else `system`) and `call` from a `ContextVar`: `%(asctime)s %(levelname)s [%(stream)s] %(call)s %(message)s`. Applied to the root handler `basicConfig` makes and to the syslog handler.

### 2. A name and number per call, set where the call begins
- **Status:** Agreed (user, 2026-12-08)
- **Plain English:** The request middleware names each request from its path and numbers it, so the `http` line and the `flow=` line that follows carry the same `speak#12`. The agent route renames its call by mode, the speech stream and each health check name themselves, and each browser entry is named for its stage and turn.
- **Pseudo-technical:** `config.begin_call(name) -> str` sets the `ContextVar` to `f"{name}#{next(counter)}"`. `main.py` keeps `CALLS = {path: (name, stream)}`; the logging middleware calls `begin_call` first and writes the `http` line to `flow_log` or `log` by that table. `agent()` calls `rename_call({"decide": "understand", "word": "wording", "label": "label-model"}.get(mode, "agent"))`, which keeps the number the middleware gave and so the `http` line, written after the route, shows the new name too. `speech()` and `health.check/record` call `begin_call("listen")` and `begin_call(f"health-{service}")`. `write_log` sets `call` to `f"{stage}@turn{turnId}"` (just `stage` with no turn) for each entry.

### 3. Split at the sinks, not in Docker
- **Status:** Agreed (user, 2026-12-08)
- **Plain English:** Docker shows one stream, so `docker compose logs backend | grep "\[flow\]"` picks one. A remote syslog receives each under its own tag, and the report script writes one file per stream.
- **Pseudo-technical:** the syslog formatter is `voai-%(stream)s: %(call)s %(message)s`. `log-report.py` parses `[stream] call` when present (older lines have neither), keeps `flow=` records in `raw.jsonl` with `stream` and `call`, `browser {json}` records in `app.jsonl`, and every other line in `system.log`.

## High-level architecture flow
```text
request -> middleware: begin_call("speak") -> speak#12
              |-> route -> flow(...)  -> voai.flow   [flow]   speak#12 flow=tts {...}
              |-> http line           -> voai.flow   [flow]   speak#12 http POST /api/tts 200 143ms
/api/status -> begin_call("status")   -> voai         [system] status#13 http GET /api/status 200 1ms
/api/log    -> per entry              -> voai.app    [app]    label@turn3 browser {...}
health      -> begin_call("health-sarvam") -> voai   [system] health-sarvam#14 health service=sarvam ...
Docker stdout: all three.   syslog: voai-flow / voai-app / voai-system.   report: raw.jsonl / app.jsonl / system.log
```

## Low-level component design
| Component | Responsibility | Interaction |
|---|---|---|
| `config.py` | loggers, `Stream` formatter, `begin_call` | `logging`, `ContextVar` |
| `main.py` | path-to-name table, the middleware names the call and picks the stream | `config` |
| `agent.py`, `speech.py`, `health.py`, `logs.py` | name their own calls | `config` |
| `scripts/log-report.py` | parse stream and call, write three files | host |

## Data contracts
```text
line:   2026-12-07 10:02:11,123 INFO [flow] speak#12 flow=tts {...}
        2026-12-07 10:02:11,130 INFO [system] status#13 http GET /api/status 200 1ms
        2026-12-07 10:02:12,001 INFO [app] label@turn3 browser {...}
raw.jsonl record: {"stream": "flow", "call": "speak#12", "flow": "tts", ...}
```

## Tool schemas
None. No new route.

## Agent flow
Unchanged.

## Open decisions
- Turning a stream off (for example silencing `[system]`) is not included; `grep -v` does it for now.
- A browser entry and the server calls of its turn are not linked by number; the `turn` entry already counts calls per route.
- Path names are fixed in `main.py`; a new route needs a row there, and falls under `[system]` named `-` until it has one.

## Risks
- A formatter change touches every line; tests read `getMessage()`, which is unchanged.
- The call number restarts at 1 when the server restarts; the line's time tells runs apart.
- A background task started inside a request keeps that request's call name (a `ContextVar` is copied); none exists today.
