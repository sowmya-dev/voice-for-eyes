# Backend API contract, version 1

**Version 1.** For the web, iOS and Android apps. The backend holds the service keys; apps never do.

## Rules for every call
- **Base:** `https://<server>`. Local: `http://localhost:3000` (through `docker compose`).
- **Bodies:** JSON, UTF-8, at most 6 MB.
- **Failure is a normal reply:** HTTP 200 with `{ "error": Code }`. Every app has its own fallback for each call.
- **Other statuses:** `403 {error:"forbidden"}` (a browser page from another site), `413` (too large), `422` (body does not match the model), `429` (logs only). Treat any non-200 as `unavailable`.
- **Token:** send `Authorization: Bearer <token>` whenever the app is configured with one. The cloud server requires it on every request, the speech stream included, and answers `401` without it; a local server ignores it.
- **Address and token:** each app takes both from its own configuration. The server's owner gives them out; neither is written in this repository.
- **Rate limits** are per server, shared by all users.
- **Privacy:** the server logs the text it is sent and returns. Never put pictures or audio in `/api/log`.

`Lang` = `en hi te kn bn gu ml mr od pa ta` (reply languages).

| Code | Meaning |
|---|---|
| `key_not_set` | the server has no key for this service |
| `off`, `not_configured` | the feature is switched off, or has no model |
| `down` | the service failed its health check |
| `rate_limited` | too many calls in the last minute |
| `unavailable` | the service failed or was too slow |

## APIs

| API | Description | Limit per minute | App waits |
|---|---|---|---|
| [`GET /api/status`](#get-apistatus) | What the server can do | | |
| [`GET /api/cloud/status`](#get-apicloudstatus) | Whether cloud help has a key | | |
| [`POST /api/agent`](#post-apiagent) | Understand, word a reply, or read label text | 60 | 4.5 s, 12 s for `label` |
| [`POST /api/tts`](#post-apitts) | Text to speech | 90 | 10 s |
| [`POST /api/ocr`](#post-apiocr) | Label photos to text lines | 20 | 12 s |
| [`POST /api/vision/fallback`](#post-apivisionfallback) | Find and count pills | 30, with `/api/cloud` | 15 s |
| [`POST /api/path`](#post-apipath) | Objects in a photo of the path ahead | 40, and a daily cap | 3.5 s |
| [`POST /api/cloud`](#post-apicloud) | Surroundings and general questions | 30, with pills | 30 s |
| [`POST /api/log`](#post-apilog) | App log entries | 120 | |
| [`WS /ws/stt`](#ws-wsstt) | Speech to text | | |

### GET /api/status
Ask at start and when the network returns.
```ts
Response {
  voice: boolean                       // speech in and out
  agent: boolean                       // /api/agent can answer
  cloud: boolean                       // /api/cloud has a key
  textReader: "google" | "device"      // "device": do not call /api/ocr
  visionFallback: boolean              // pills can be counted
  countKey: "roboflow" | "openrouter"  // the key counting needs
  keys: { roboflow, google, sarvam, openrouter: boolean }
  health: { roboflow, google, sarvam: "unchecked" | "not_set" | "ok" | "down" }
}
```

### GET /api/cloud/status
```ts
Response { keyConfigured: boolean }
```

### POST /api/agent
```ts
Request {
  mode: "decide" | "word" | "label"
  lang: Lang
  text?: string        // ≤500, what the user said
  history?: { role: "user" | "assistant", text: string /* ≤500 */ }[]  // ≤12
  // decide
  waitingFor?: "risk" | "offer" | "more_text" | "move_medicine" | null
  offer?: "all" | "expiry" | "count" | "dose" | null
  labelRead?: boolean
  entryLabels?: string[]  // ≤40 of ≤60
  shelf?: string[]        // medicines shown, ≤20 of ≤60
  // word
  draft?: string          // ≤1500, the reply to reword
  mustSay?: string[]      // ≤6
  mesh?: string[]         // ≤40 of ≤120, lines read from the strip
  // label
  lines?: { text: string /* ≤200 */, x, y, w, h: number }[]  // ≤120
}
Response =
  | { action: { name, args } }   // decide
  | { say: string }              // decide, word
  | { label: { name: string|null, generic: string|null, packPerStrip: number|null,
               entries: { label: string, value: string }[] } }  // label
  | { error: "key_not_set" | "down" | "off" | "rate_limited" | "unavailable" | "bad_action" }
```

| `action.name` | `args` |
|---|---|
| `read_medicine` | `topic`: identify, expiry, dosage, count, composition, description, read_all, nutrition, warnings, which_to_take, took_one, took_more, detail, shelf. Optional `detail`, `medicine` |
| `answer_question` | `answer`: yes, no |
| `get_help` | `kind`: emergency, unwell |
| `set_language` | `language`: a `Lang` |
| `app_command` | `command`: start_over, back, later, continue, take_photo, open_settings, next |
| `describe_surroundings` | `question`: free text |

```json
{"mode": "decide", "lang": "en", "text": "when does it expire"}
```

### POST /api/tts
```ts
Request  { text: string /* 1-2500 */, lang: Lang, pace?: number /* 0.5-2, default 1 */ }
Response { audio: string /* base64 WAV, 24 kHz */ }
       | { error: "key_not_set" | "rate_limited" | "unavailable" }
```
```json
{"text": "Take one tablet.", "lang": "en"}
```

### POST /api/ocr
```ts
Request  { images: string[] }  // 1 or 2 base64 JPEGs, ≤4,000,000 characters each
Response { pages: Page[] }     // one per image, same order
       | { error: "off" | "key_not_set" | "down" | "rate_limited" | "unavailable" | "too_large" /* 413 */ }
Page { width: number, height: number,
       lines: { text: string, score: number, box: { x, y, w, h: number }, size: number /* letter height */ }[] }
```
```json
{"images": ["aGk="]}
```

### POST /api/vision/fallback
```ts
Request  { imageJpeg: string }  // base64 JPEG, ≤4,000,000 characters
Response {
  strip: Box | null
  full: Pocket[], empty: Pocket[]
  count?: number          // pills present, when the server is sure
  emptyKnown?: true       // `empty` is complete, so [] means none are empty
  strips?: number         // strips seen
  approx?: { pills: number, empty: number, unsure: number }  // never say as a count
  problem?: "blurry" | "foil" | "strips" | "inconsistent" | "unclear" | "bad_answer"
} | { error: "off" | "key_not_set" | "not_configured" | "down" | "rate_limited" | "unavailable" }
Box = { x, y, w, h: number }
Pocket = Box & { confidence?: number }  // box detectors
       | { row, col: number }           // vision-model detector
```
Which detector runs is a server setting, so handle both `Pocket` shapes and rely only on what is listed.
```json
{"imageJpeg": "aGk="}
```

### POST /api/path
For the path screen (obstacle alerts). Send it only while cloud help is on: the photo goes to Google. The phone works out distance and side from each box; drop a reply that comes more than 2.5 s after its photo.
```ts
Request  { imageJpeg: string }  // base64 JPEG, ≤1,000,000 characters; send ≤640 px on the long side
Response { objects: { name: string,                    // Cloud Vision's name, such as "Chair"
                      score: number,                   // 0.5 to 1
                      box: { x, y, w, h: number } }[] } // fractions of the image, top-left origin; ≤20, best first
       | { error: "off" | "key_not_set" | "down" | "rate_limited" | "unavailable" | "too_large" }
```
```json
{"imageJpeg": "aGk="}
```

### POST /api/cloud
Medicine and dose questions are refused here (`blocked`).
```ts
Request  { task: "general" | "scene", lang: Lang, text: string /* 1-500 */,
           imageJpeg?: string,                                   // for "scene"
           history?: { question: string, answer: string }[] }    // ≤4
Response { text: string, model: string }
       | { error: "key_not_set" | "blocked" | "rate_limited" | "unavailable" }
```
```json
{"task": "general", "lang": "en", "text": "who is Gandhi"}
```

### POST /api/log
```ts
Request  { entries: Entry[] }  // 1-50
Entry { at: number, stage: string /* 1-60 */, outcome: "ok" | "error",
        turnId?: number, durationMs?: number, code?: string /* ≤120 */,
        detail?: Record<string, string | number | boolean | null> }  // ≤20 fields; whole entry ≤4000 characters
Response 204, no body | 429 { error: "rate_limited" }
```
```json
{"entries": [{"at": 1, "stage": "label", "outcome": "ok"}]}
```

### WS /ws/stt
`wss://<server>/ws/stt?language_code=auto` or `xx-IN` (any `Lang`, or `as brx doi kok ks mai mni ne sa sat sd ur`).

Optional `&voices=<id>`: a random id the app makes, 16 to 64 of `A-Z a-z 0-9 _ -` (anything else is ignored). The server then tells speakers apart. Send the same id after a reconnect to keep the same labels; make a new one to forget them. Voice signatures are kept in memory only and dropped after ten idle minutes.

An app sends no `Origin`. A browser's `Origin` must be the server's own: another website is closed with code 1008, as is an unknown language.

| App sends | |
|---|---|
| `{ "event": "audio_input", "audio": string }` | base64 PCM, 16-bit, 16 kHz, mono; about 100 ms each, ≤64,000 characters |
| `{ "event": "end" }` | no more audio |

A message over 128 KB closes the stream (code 1009).

| Server sends | |
|---|---|
| `{ "event": "session.begin" }` | listening |
| `{ "event": "transcript.partial", "text" }` | while the user speaks |
| `{ "event": "transcript.final", "text", "language"?, "language_confidence"?, "base_language"?, "speaker"? }` | one utterance. Use `base_language` when present. `speaker` is `"1"` to `"4"`, only with `voices`; it is left out when the voice cannot be judged, for example on a sentence under 1.5 seconds |
| `{ "event": "error", "code", "is_fatal", "message" }` | `code`: `key_not_set`, `invalid_subscription_key`, `unavailable`. If fatal, do not reconnect for the first two |

Other events and fields may arrive. Ignore them.

## Changing this contract
- Version 1 only grows: new routes, new optional request fields, new response fields. Apps ignore what they do not know.
- Anything else (removing, renaming, retyping, newly requiring) goes to a new path, `/api/v2/...`, and version 1 stays until the apps have moved.
- A backend change to a route changes this file in the same pull request.
