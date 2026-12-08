# Design: service-health-checks

## Context
The backend only checks whether keys are set (`roboflow_problem` in `backend/app/strips.py`, `text_reader` in `ocr.py`, `status` in `main.py`). A wrong key or an outage shows up on first use: a label read waits up to 10 s for Google before falling back to the device. Logging of every flow is in `platform-and-privacy` decision 13. See [`proposal.md`](proposal.md) for the motivation.

## Design decisions
Decisions 1-3 were chosen by the user on 2026-11-29; 4 and 5 were agreed when the user approved the change ("go, implement all three").

**As built (2026-11-29):** `backend/app/health.py`, started by the FastAPI lifespan in `main.py`; engine adapters, `/api/status`, `/api/agent` and `/api/tts` treat `down` as not set up; Settings lists the services (`serviceRows` in `web/js/ui/render.js`). Tests: `backend/tests/test_health.py`, `web/test/logs.test.js`. Live check in Docker on 2026-11-29: Roboflow, Google Cloud Vision and Sarvam all `ok` (584-803 ms), after start-up had completed.

### 1. One cheap real call per service
- **Status:** Agreed (user, 2026-11-29: "Cheapest live call")
- **Plain English:** Each service gets one real call that proves the key works and the service answers, chosen to cost as little as possible. Roboflow is asked about its key (free). Google reads a tiny blank image (1 Vision unit; the first 1,000 a month are free). Sarvam identifies the language of one word, the smallest call the app already makes. A service with no key is not called.
- **Pseudo-technical:** `CHECKS = {roboflow: GET https://api.roboflow.com/?api_key=KEY -> 200, google: POST VISION_URL {requests: [{image: 1x1 PNG, features: [TEXT_DETECTION]}]} X-Goog-Api-Key -> 200 and no responses[0].error with code 7/16, sarvam: AsyncSarvamAI(key).text.identify_language(input="hello") -> language_code}; key missing -> not_set`

### 2. Once at container start, settings in `.env`
- **Status:** Agreed (user, 2026-11-29: "All these calls SHOULD happen ONLY ONCE while bringing the CONTAINER UP. Let's control the time period, periodicity and health check policy from config.")
- **Plain English:** The checks run once, in the background, when the backend starts, and the app does not wait for them. Two optional settings change this: the policy (real calls, keys only, or off) and the timeout per call. Nothing repeats them while the container runs.
- **Pseudo-technical:** `FastAPI lifespan: asyncio.create_task(run_checks()); run_checks: await gather(*(check(s) with timeout HEALTH_CHECK_TIMEOUT_S)), once, no loop. HEALTH_CHECK_POLICY in {live, keys, off} default live; HEALTH_CHECK_TIMEOUT_S > 0 default 10; invalid -> default, warned once (same as pick())`

### 3. The app uses the result
- **Status:** Agreed (user, 2026-11-29: "Docker log + app uses it")
- **Plain English:** `/api/status` tells the browser each service's health. A service found down is treated exactly as if its key were not set, so the app takes the path it already has for that case straight away instead of waiting for a failure. Settings lists each service's state.
- **Pseudo-technical:** `health: dict[service, Health]; Engine.problem() returns "down" when health[s].state == "down" (roboflow, google); status(): voice/agent false when health["sarvam"] == down; status adds {health: {roboflow, google, sarvam: state}}`

### 4. Health lives in one place on the server
- **Status:** Agreed (user, 2026-11-29)
- **Plain English:** One small table on the server holds the latest result for each service. The engine adapters, `/api/status` and the speech socket read it; only the check task writes it.
- **Pseudo-technical:** `health = {s: Health(state="unchecked") for s in SERVICES}; written by run_checks only`

### 5. Log lines
- **Status:** Agreed (user, 2026-11-29)
- **Plain English:** Each result is one line in the Docker log; a service that is down is a warning. A round ends with a one-line summary.
- **Pseudo-technical:** `log.info("health service=%s state=ok ms=%d"); log.warning("health service=%s state=down code=%s ms=%d"); log.info("health round ok=%d down=%d not_set=%d")`

## High-level architecture flow
```text
docker compose up -> backend starts -> serves requests at once
                       \-> background task: check roboflow, google, sarvam (timeout each) -> health table -> Docker log
browser -> /api/status -> keys set AND health not down -> engines and voice the app uses
```

## Low-level component design
| Component | Responsibility | Interaction |
|---|---|---|
| HealthChecks | runs the three checks once per container start and writes the health table | started by the FastAPI lifespan |
| Health table | latest result per service | read by engine adapters, `/api/status`, `/ws/stt` |
| Engine adapters (`platform-and-privacy`) | report `down` as a problem | used by `text_reader()` and `pocket_detector()` |
| Settings screen | lists each service's state | reads `status.health` |

## Data contracts
```text
Service = 'roboflow' | 'google' | 'sarvam'
Health  = { state: 'ok'|'down'|'not_set'|'unchecked', code?: string, checkedAt?: iso, ms?: int }
Status  = existing /api/status fields + { health: { roboflow: Health.state, google: Health.state, sarvam: Health.state } }
Settings (.env): HEALTH_CHECK_POLICY=live|keys|off  HEALTH_CHECK_TIMEOUT_S=10
```

## Tool schemas
```text
check(service, timeout_s) -> Health
run_checks() -> None                    (background; writes health, logs each result)
GET /api/status -> Status
```

## Agent flow
container up -> start serving -> background checks -> health table -> log -> browser reads /api/status -> app uses the services that are up.

## Open decisions
- Roboflow's free key check (`GET api.roboflow.com/?api_key=`) proves the key but not that each model in `ROBOFLOW_MODEL_ID` exists. Recommendation: key only; a missing model already fails into the fallback path.
- With the default (once at start), a service that is down at start stays skipped until the container restarts, even after it recovers. Accepted (user, 2026-11-29: "ONLY ONCE after a container is brought up"); restart the container to check again.
- G3: "down counts as not set up" changes when `platform-and-privacy` (Swappable vision engines, Speech-to-text through Sarvam) and `voice-interaction` pick their fallback. Recommendation: no MODIFIED edits; those requirements already define the fallback for a service that cannot be used, and this change only adds a reason.
- Whether to also check OpenRouter (cloud help). Not asked for. Recommendation: no.

## Risks
- Each Google check uses 1 Vision unit, once per container start.
- Roboflow takes its key only in the URL. The check must not log that URL; httpx's own logger is already set to warnings only.
- A slow or flaky network at start can mark a working service down for the whole run (see Open decisions).
