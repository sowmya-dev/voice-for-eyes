# Design: path-objects

## Context
Obstacle alerts (VoAI-core, VoAI-iOS and VoAI-Android, change `obstacle-alerts`) start with Google Cloud Vision, as the owner decided on 13 December 2026. The phone sends one photo per check; this route returns what Cloud Vision finds. The phone works out distance and side from the boxes and its own tilt; the core decides what is said.

Today `ocr.py` holds the shared Cloud Vision client (`VISION`, a `RestService` with the key in a header), `health.py` checks the `google` service at start, `guard.too_many_calls` limits calls per route, and `metrics.meter`/`note` cost each call from `rates.json`. The owner's rule: add-only, and existing flows are never impacted.

## Design decisions

### D1. A route of its own, reusing the shared client (Agreed)
`POST /api/path { imageJpeg } -> VISION.post(key, { requests: [{ image, features: [{ type: OBJECT_LOCALIZATION, maxResults: 20 }] }] }, timeout=3)`
Plain English: a new route keeps label reading untouched. Importing the existing client follows the one-client-per-service rule without editing `ocr.py`.

### D2. Boxes as fractions of the image (Agreed)
`box = { x: min(xs), y: min(ys), w: max(xs) - min(xs), h: max(ys) - min(ys) } from normalizedVertices ; missing coordinates are 0`
Plain English: Cloud Vision gives corners as fractions, and leaves out a coordinate when it is 0 (as `ocr.py` already notes). The phone knows its own image size, so fractions avoid converting twice.

### D3. Names as Cloud Vision gives them (Agreed)
`name = localizedObjectAnnotations[i].name` ("Chair", "Person"), unchanged
Plain English: the core understands these names in any letter case and translates them. The server does not drop generic boxes such as "Furniture"; the phone does, because it decides which box covers which.

### D4. Three-second limit (Agreed)
`timeout = 3 s ; on timeout or error -> { error: "unavailable" }`
Plain English: an answer later than that describes where the user was, not where they are. The phone also discards replies that arrive more than 2.5 s after the photo (its design).

### D5. Spending limits apart from other routes (Agreed)
`too_many_calls(path_calls, 40) ; day counter (UTC) < PATH_CALLS_PER_DAY (default 2000) ; PATH_CHECK=off -> { error: "off" }`
Plain English: walking mode can send a photo every 1.5 seconds, which is 40 a minute. A separate counter means path checks can never use up the label reader's allowance, and the daily cap bounds the bill at about $4.50 a day once the free 1,000 a month are used. The switch turns the route off without a new release.

### D6. Logged like every call, photo never kept (Agreed)
`m = meter("google-vision-objects") ; note(images=1) ; flow("path", meter=m, image_bytes=size_of(imageJpeg), objects=[[name, round(score, 2)]], error=...)`
Plain English: the call's time, result and cost go to the service-call stream, as for every other service. Only the photo's size is logged, never its content (contract rule D21).

## High-level architecture flow
```
phone (path screen): photo + tilt ──POST /api/path──> backend path.py ──OBJECT_LOCALIZATION──> Cloud Vision
                                     <── { objects: [{ name, score, box }] } ──┘
phone: floor contact + tilt -> distance, side, corridor ──> core pathFrame (source 'cloud') ──> cue / sentence
```

## Low-level component design
- `backend/app/path.py` (new): `PathRequest(imageJpeg: str)`, `path_calls` deque, a day counter, `find_objects(image) -> dict`, `objects_from(response) -> list`, and the route. It imports `VISION` and `VISION_URL` from `ocr.py`, reading them without changing them.
- `backend/app/main.py`: `path` added to the routers it includes. One line, nothing else changes.
- `backend/app/rates.json`: `"google-vision-objects": {"currency": "USD", "units": {"images": [2.25, 1000]}, "checked": "2026-12-13", "source": "https://cloud.google.com/vision/pricing", "note": "first 1,000 units a month are free, not modelled"}`.
- `docs/api/contract.md`: a row in the API table and a section with the types and one example.
- `.env.example`: `PATH_CHECK=on`, `PATH_CALLS_PER_DAY=2000`.
- `backend/tests/test_path.py` (new): Cloud Vision mocked; replies, errors, limits, log line, and the photo kept out of logs.

## Data contracts
```ts
// POST /api/path, limit 40 per minute and PATH_CALLS_PER_DAY per day; the app waits 3.5 s
Request  { imageJpeg: string }   // base64 JPEG, ≤1,000,000 characters; the phone sends ≤640 px on the long side
Response { objects: { name: string,                 // Cloud Vision's name, such as "Chair"
                      score: number,                // 0.5 to 1
                      box: { x, y, w, h: number }   // fractions of the image, top-left origin
                    }[] }                           // ≤20, highest score first
       | { error: "off" | "key_not_set" | "down" | "rate_limited" | "unavailable" | "too_large" }
```
```json
{"imageJpeg": "aGk="}
```
Cloud Vision request and the part of its reply that is used:
```json
{"requests": [{"image": {"content": "<base64>"}, "features": [{"type": "OBJECT_LOCALIZATION", "maxResults": 20}]}]}
{"responses": [{"localizedObjectAnnotations": [{"name": "Chair", "score": 0.91,
  "boundingPoly": {"normalizedVertices": [{"x": 0.31, "y": 0.52}, {"x": 0.48, "y": 0.52}, {"x": 0.48, "y": 0.9}, {"x": 0.31, "y": 0.9}]}}]}]}
```

## Tool schemas
None. The model's actions are unchanged.

## Agent flow
None.

## Open decisions
None. Agreed with the owner on 13 December 2026: all decisions above, a daily cap of 2,000 (the owner pays as it goes and may raise it), and one photo per check.

## Risks
- Cloud Vision may miss small, partly hidden or far objects; the core never says "clear" for this reason.
- Each check is about 0.5 to 1.5 s, so a walking user is up to 2 m closer when warned. "What's ahead?" works best standing still.
- Street photos with people's faces go to Google. The phones send them only with cloud help switched on, as for room descriptions.
- The rate in `rates.json` was checked on 13 December 2026 and can change.
