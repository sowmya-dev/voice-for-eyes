# Design: core-module

## Context
`web/js/core/` already imports only its own files and reaches the device through `createAssistant(ports)`. Part of the safety-relevant logic sits outside it, in `web/js/io/vision.js`. The approved design is `docs/superpowers/specs/2026-12-10-mobile-apps-design.md`.

Checked on 2026-12-10: the current core, bundled into one file, ran in macOS JavaScriptCore. It answered an expiry question and rendered all 11 languages. This was a throwaway run, not on an iOS device. Android's engine has not been tried.

No open branch touches `web/js/core/`, `web/js/io/vision.js` or `web/strings.json`.

Prerequisite: a go-ahead to create the public repository `Saketh-77/VoAI-core`.

## Design decisions

### D1. Own public repository (Agreed)
`repo := Saketh-77/VoAI-core (public)`
The logic gets its own repository, under the account signed in on this machine, which cannot create repositories under `sowmya-dev`.

### D2. Plain copy, no history rewrite (Agreed)
`VoAI-core@first = copy(web/js/core, strings.json, core tests)`
Files are copied in one commit that names the source commit. Old history stays readable here.

### D3. What moves (Agreed)
`core += {readWith, readCloud, countFrames, readOriented, unrotate, reliableCount} from io/vision.js`
These decide what counts as read or counted, so every app must share them. Pixel work (JPEG encoding, rotation, cleanup, OCR) stays in each app. `readCloud` takes the JPEG encoder as a required argument.

### D4. Release files and how they are consumed (Agreed)
```
tag vX.Y.Z -> test -> release { voai-core-X.Y.Z.tgz, voai-core.js, SHA256SUMS }
web: package.json "voai-core": "<tgz url>"   (lockfile keeps the checksum)
mobile: download voai-core.js for X.Y.Z, verify checksum
```
The web app installs the package from the release address, because the Docker build image has no `git`. Mobile apps get one file that defines `VoAICore`. No package registry and no login are needed. Any other JavaScript client uses the package; any other engine uses the file. `README.md` explains both.

### D5. Plain JavaScript, no new build for the web (Agreed)
`exports "./*" -> "./src/*"`
The package ships source files. The web build bundles them as it does today, so lazy language loading still works.

### D6. Specs stay here (Agreed)
`behaviour specs := voice-for-eyes/openspec`
Moving the specs is a separate change. Until then, a change to core behaviour is proposed here and implemented in `VoAI-core`.

### D7. Server agreement tests stay here (Agreed)
`test(web): backend lists == voai-core@pinned lists`
They need both the server source and the core. They catch a mismatch when the version is raised, not when the core changes.

## High-level architecture flow
```
            VoAI-core  --tag-->  GitHub release
                                   |            \
                               .tgz |             \ voai-core.js
                                    v              v
voice-for-eyes/web  <--- npm ci          VoAI-iOS / VoAI-Android (later)
        |  /api, /ws                               |
        v                                          | /api, /ws
voice-for-eyes/backend  <--------------------------
```

## Low-level component design
```
VoAI-core/
  src/            the modules from web/js/core, reply-text/, reading.js (D3), testing.js
  strings.json
  test/           tests that need only the core, and their fixtures
  docs/host-ports.md
  build.js        src/index.js -> dist/voai-core.js (all languages inside)
  .github/workflows/  test on pull request, release on tag
```
`index.js` exports `createAssistant`, `createKeyBanner`, `render`, `loadReplyText`, `blankView`, `isEcho`, `strings` and the reading functions of D3.

Host to core, one turn:
```
host: speech final -> assistant.hear({text, sttLang, probability})
core: ports.capture() -> reading -> safety and expiry rules
core: ports.onView(view), ports.say(text, lang)
```

In `web/`: `js/core/` and `strings.json` are removed; imports become `voai-core/<module>.js`; `build.js` copies `strings.json` from the package; `io/vision.js` imports the D3 functions. Tests that use `io/`, `ui/`, styles or backend source stay.

## Data contracts
Host functions (`ports`), as the core calls them today:

| Name | Shape |
|---|---|
| `capture(options)` | `-> { reading, quality: {sharpness, contrast, brightness, motion}, frontCamera? }` |
| `countTablets` | `null`, or `() -> { count, empty, strips, why, approx?, problem? }` |
| `say(text, lang, onStart)` | `-> 'end' \| 'cancelled' \| 'unspoken'` |
| `stopSpeaking()`, `setSpeechLanguage(code)` | no result |
| `agent` | `null`, or `{ decide(req), word(req), label?(req) }` |
| `cloud({task, lang, text, image, history})` | `-> { text } \| { error }` |
| `cloudState()` | `-> { enabled, keyConfigured, online }` |
| `onView(view)` | the View in `contract.js` |
| `panel(command)`, `log(entry)`, `using(operation)` | no result |
| `dial(number)` | `-> boolean` |
| `now()`, `sleep(ms)`, `timer(ms, fn)`, `today()` | milliseconds, promise, cancel function, `{year, month, day}` |

Text line from any reader: `{ text, score, box: {x, y, w, h}, size? }` in camera-frame pixels.

Haptics functions are not part of this change.

## Tool schemas
None. The conversation agent's tools stay in the backend and do not change.

## Agent flow
None. The conversation flow moves without change.

## Open decisions
None.

## Risks
- Two repositories: a logic fix reaches the web app only after a release and a version bump.
- The web build now downloads from GitHub; an outage stops builds, not the running app.
- Server and core lists can disagree until the version is raised (D7).
- JavaScriptCore on a real iPhone and the Android engine are unverified.
- Found, not fixed here: dates in Odia print in English, because `od-IN` is not a locale the date formatter knows (`or-IN` is). It needs its own change.
