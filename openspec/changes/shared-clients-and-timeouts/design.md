# Design: shared-clients-and-timeouts

## Context
GitHub issue #5, section 3. Today each call builds its own client: `httpx.AsyncClient(...)` in `agent.py` (`ask_sarvam`), `ocr.py` (`ask_vision`), `cloud.py` (`ask_openrouter`) and `health.py` (two checks), and `AsyncSarvamAI(...)` in `tts.py`, `speech.py` (twice) and `health.py`. A new client means a new TLS connection each time. `AGENT_TIMEOUT_S = 4.0` in `agent.py` covers every `ask_sarvam` call, including `label` mode with `max_tokens` 900. The device reader `readOriented` in `web/js/io/vision.js` reads every copy upright, then, when the name or expiry is missing, reads the probe copy at all three quarter turns before choosing which turns to confirm. `health.py` runs once per container start, as agreed in `service-health-checks`. See [`proposal.md`](proposal.md) for the motivation. Issue #11 owns the end-to-end measurement and target.

**As built (2026-12-06):** `backend/app/clients.py` (`ServiceClient`, `HttpClient`, `SarvamClient`, `close_all`); `agent.py`, `ocr.py`, `cloud.py`, `tts.py`, `speech.py`, `health.py` use them; `config.seconds()` reads the time settings; `time_limit()` in `agent.py`; `record()` and `recheck_loop()` in `health.py`; `readOriented` in `web/js/io/vision.js` returns `turns`, and the `label` log entry carries `turns` and `readMs`. Resolved open decisions: `AsyncSarvamAI` accepts a shared `httpx_client`, so `SarvamClient` runs on `HttpClient`'s pool; Roboflow left out. Tests: `backend/tests/test_clients.py` (and `conftest.py`, which resets the singletons around every test), `web/test/vision.test.js`. Checked on a local server: 5 calls opened 5 connections with a client per call and 1 with the singleton. Not measured: the saving on real TLS calls to Sarvam, Google and OpenRouter, the real label-timeout rate, or the device read time on a phone (decision 6 is still to do with the Docker log). Not run in Docker.

Nothing here is measured yet. Every number below is a starting value to be set after the measurement in decision 6.

## Design decisions
Decision 1 was chosen by the user on 2026-12-06. Decisions 2-8 were agreed when the user approved the change ("apply it", 2026-12-06), with the Open decisions below resolved by their recommendations.

### 1. One client per service, each a singleton class
- **Status:** Agreed (user, 2026-12-06: "Use Singleton class to use one client per app life cycle.")
- **Plain English:** Each outside service gets one client that is built the first time it is needed and then reused by every request until the app stops. Reusing it keeps the connection open, so the second and later calls skip the connection set-up. A small base class holds the one instance, so each service only says how to build and close its client. The shared HTTP pool is one such client, used by Sarvam chat, Google Cloud Vision, OpenRouter and the health checks, because one pool already keeps a separate connection per host.
- **Pseudo-technical:** `class ServiceClient: _instance = None; @classmethod get() -> builds on first use, returns the one instance; @classmethod async close(); @classmethod reset(); @classmethod use(double). Subclasses: HttpClient (httpx.AsyncClient(limits=...), per-request timeout=...), SarvamClient (AsyncSarvamAI(api_subscription_key=key)). New file backend/app/clients.py. main.py lifespan: yield; await close_all()`

### 2. Clients are built on first use, never at start-up
- **Status:** Agreed (user, 2026-12-06: "apply it")
- **Plain English:** The app must start with no keys, so nothing is built at start. A service with no key never gets a client. Sarvam's client needs the key when it is built, so it is built at the first call that has one. If the key it was built with differs from the one now set (which only happens in tests, because `.env` is read once at container start), it is rebuilt.
- **Pseudo-technical:** `SarvamClient.get(): key = env("SARVAM_API_KEY"); if not key -> raise NoKey (callers already return key_not_set before this); if instance is None or instance.key != key: instance = build(key)`

### 3. How the clients reach the code and the tests (dependency injection)
- **Status:** Agreed (user, 2026-12-06: "apply it")
- **Plain English:** Nothing is injected today. Each function reaches for whatever it needs, and tests swap whole functions (for example `monkeypatch.setattr(agent, "ask_sarvam", fake)`). To keep that simple, the singleton classes are the one place a client comes from, and each request function asks them at call time. A test installs a double on the singleton and removes it afterwards. FastAPI's `Depends` is not used, because the clients are used deep inside functions (`converse`, `ask_sarvam`), not at the route, and passing them down the call chain would change many signatures for no gain.
- **Pseudo-technical:** `ask_sarvam(...): client = HttpClient.get(); await client.post(url, json=..., timeout=AGENT_TIMEOUT_S). Tests: HttpClient.use(fake) / HttpClient.reset() in a fixture. Existing monkeypatches of ask_sarvam, ask_vision, ask_openrouter, ask_sarvam_tts stay valid.`

### 4. The speech stream is still one connection per session
- **Status:** Agreed (user, 2026-12-06: "apply it")
- **Plain English:** A live speech stream belongs to one browser session, so it cannot be shared. It is opened from the shared Sarvam client and closed when the session ends. The one-off language-identification calls inside the stream use the shared client instead of making a new one for each transcript.
- **Pseudo-technical:** `connect_sarvam(key, **options) -> SarvamClient.get().speech_to_text_realtime_streaming.connect(**options) (per session, async with); identify_base_language uses SarvamClient.get().text`

### 5. A label read gets its own time limit
- **Status:** Agreed (user, 2026-12-06: "apply it")
- **Plain English:** The 4-second limit suits "understand the question" and "word the reply", which are short. A label read can produce up to 900 tokens, so it may be cut off before it finishes, and the browser then reads the label without the model's help. The label read gets its own limit, set in `.env`. The starting value is 10 seconds, the same as the Google read, and is set after reading the Docker log for `agent label failed: ReadTimeout` lines (decision 6). A timeout becomes its own log line so it can be counted.
- **Pseudo-technical:** `AGENT_LABEL_TIMEOUT_S = float(env("AGENT_LABEL_TIMEOUT_S", "10")), invalid or <= 0 -> default, warned once (as pick()); ask_sarvam(..., timeout) -> label: AGENT_LABEL_TIMEOUT_S, decide/word: AGENT_TIMEOUT_S (4.0); except httpx.TimeoutException -> log.warning("agent %s timeout after %ds", mode, timeout); return {"error": "unavailable"}`

### 6. Measure before and after
- **Status:** Agreed (user, 2026-12-06: "apply it")
- **Plain English:** Before changing a limit or claiming a gain, count how many label reads time out today and how long a Sarvam, Vision and TTS call takes with and without a reused connection. The log already has each call's time, and issue #11 will add a per-step timeline; this change adds only what is missing: the label timeout line and the device read cost.
- **Pseudo-technical:** `before: grep "agent label failed" in docker compose logs backend, and "http POST /api/* ms"; after: the same, plus flow=ocr-device {turns, ms} (browser log entry)`

### 7. The device reader stops at the first confirmed turn
- **Status:** Agreed (user, 2026-12-06: "apply it")
- **Plain English:** Today the probe copy is read at all three quarter turns, then the turns are ranked by how much text each found, and the best one that shows the missing field is confirmed. That is three full reads even when the first turn already shows the answer. The change reads the turns one at a time and stops as soon as every missing field has a confirmed turn. If more than one turn would have shown the same field, the earlier turn now wins instead of the one with most text. Tests on the real fixtures (`web/test/fixtures/voai-cartons.json`) must show the same readings as before; if any differ, this decision is not agreed as written.
- **Pseudo-technical:** `for turn of [1,2,3]: lines = read(probe, turn); fields = extractFields(lines); for missing of (name, expiry) not yet confirmed: if fields[missing]: confirm with second copy at turn; if agreed -> keep, mark found; stop when no missing field is left. Log {turns: n, ms}`

### 8. Optional recheck of a service found down
- **Status:** Agreed (user, 2026-12-06: "apply it")
- **Plain English:** `service-health-checks` agreed that a service found down stays down until the container restarts ("ONLY ONCE"). Issue #5 asks for a retry after some minutes. To respect the agreed behaviour, the recheck is off unless an interval is set in `.env`. When it is set, only a service that is down is checked again, in the background, using the same check as at start, and the app uses it again once it passes.
- **Pseudo-technical:** `HEALTH_RECHECK_MINUTES (default unset = off; invalid or <= 0 = off, warned once). lifespan: task = create_task(recheck_loop()); recheck_loop: while True: await asyncio.sleep(minutes*60); for s in SERVICES if is_down(s): health[s] = await check(s, policy, timeout); log. Cancelled at shutdown. health[...] still written only by the checks (run_checks and recheck_loop)`

## High-level architecture flow
```text
request -> route -> function asks the singleton -> the one client for that service -> service
                                                    (built on first use, closed at shutdown)
speech session -> SarvamClient.get() -> one stream for that session -> closed with the session
app start -> health round (once) -> optional recheck loop for services that are down
browser read -> upright copies -> missing field? -> turn 1, 2, 3 one at a time -> stop at the first confirmed turn -> log turns and ms
```

## Low-level component design
| Component | Responsibility | Interaction |
|---|---|---|
| `ServiceClient` (base) | holds the one instance; `get`, `close`, `reset`, `use` | subclassed once per service |
| `HttpClient` | the shared `httpx.AsyncClient` | used by `ask_sarvam`, `ask_vision`, `ask_openrouter`, the Google and Roboflow health checks |
| `SarvamClient` | the shared `AsyncSarvamAI` | used by `ask_sarvam_tts`, `connect_sarvam`, `identify_base_language`, `check_sarvam` |
| FastAPI lifespan | closes every built client; starts and cancels the recheck task | `main.py` |
| Label read limit | `AGENT_LABEL_TIMEOUT_S` for `label` mode, `AGENT_TIMEOUT_S` for the rest | `ask_sarvam` |
| `readOriented` | reads turns one at a time and stops when nothing is missing | `web/js/io/vision.js` |
| Recheck loop | rechecks only services that are down | `health.py` |

## Data contracts
```text
Settings (.env, all optional): AGENT_LABEL_TIMEOUT_S=10   HEALTH_RECHECK_MINUTES=(unset: off)
ServiceClient = { get(): client, close(): None, reset(): None, use(double): None }
Log lines (Docker):
  agent <mode> timeout after <seconds>s
  health service=<s> state=ok recheck=true
BrowserLogEntry for a device read adds detail: { turns: 0..3, ms: int }
```
No change to `/api/*` request or response shapes.

## Tool schemas
None. The model's tool list and the label schema are not touched.

## Agent flow
None changes. Understand (`decide`), read (`label`), word (`word`) and speak keep their order; only the connection and the time limit behind each call change. Expiry and dosage still come only from the printed label, through the fixed rules.

## Open decisions
- **Whether the Sarvam SDK can share the HTTP pool.** `AsyncSarvamAI` may accept a shared `httpx` client. This has not been checked. If it does, `SarvamClient` is built on `HttpClient`; if not, it keeps its own pool. A short check against the installed `sarvamai` version comes first.
- **Roboflow.** `infer_strip` in `strips.py` also builds an `InferenceHTTPClient` per call. It is a synchronous client run in a thread, and whether one instance is safe across threads is not checked. Recommendation: leave it out of this change.
- **Recheck default (decision 8).** It conflicts with the agreed "only once" in `service-health-checks`, so it is off by default. Recommendation: keep it additive in this change and make no MODIFIED edit there (G3), as that change did for `platform-and-privacy`. If you would rather drop the recheck, delete requirement 4 and decision 8.
- **Label limit value.** 10 seconds is a starting value, not a measurement.
- **Device read order.** Whether "earlier turn wins" is acceptable depends on the fixture check in decision 7.
- **More than one worker.** Singletons, the call counters in `guard.py` and the health table are per process. With one `uvicorn` worker (today) this is correct; with more, each worker has its own. Noted, not changed.

## Risks
- A shared connection can go stale after a long idle time, and the first call after it can fail. The pool must drop idle connections after a short keep-alive, and a failed call still falls back as today.
- One client shared by every request means one failure mode is shared too. A bug in building it would affect every call to that service. Building it on first use, and falling back as today when a call fails, keeps this contained.
- A singleton holds state between tests. Every test fixture must call `reset()`, or a double leaks into the next test.
- The earlier-turn-wins rule in decision 7 can pick a different turn than today in rare cases.
- This change has no timing results yet. Do not claim a gain before decision 6 is done.
