# Design: API contract, cloud backend, shared core and mobile apps

## Context
We want an iOS app (repo `VoAI-iOS`), later an Android app, built the same way. Backend work must not stall app work.

Today:
- The backend (`backend/app/`) is a thin key-holding relay: 8 HTTP routes and 1 speech WebSocket.
- The product logic (safety, label parsing, expiry, conversation, reply text) is JavaScript in `web/js/core/`. It imports only its own files and talks to the device through `createAssistant(ports)` (`web/js/core/assistant.js`).
- The backend is unsafe to expose: it has no login, and the `Origin` check does not stop a non-browser client.

**Non-goals:** rewriting the core in Swift or Kotlin, moving logic into the backend, user accounts, auto-deploy, building the Android app now, haptics on the web.

## Decisions you made
| Topic | Chosen | Not chosen |
|---|---|---|
| Shared logic | Its own repo, `VoAI-core` | `core/` folder in this repo; Kotlin Multiplatform rewrite |
| Cloud | Google Compute Engine VM running docker compose | Cloud Run with compose; Cloud Run backend only |
| Mobile specs | Include haptics for iOS and Android | |
| New repos | Public, under `Saketh-77` | Under `sowmya-dev`; a new organisation |

## Order
Each step is its own OpenSpec change (G1), reviewed before any code (CLAUDE.md).

1. `VoAI-core`: a module in its own repo, consumed by web, iOS and Android
2. API contract
3. Cloud deploy
4. `VoAI-iOS` repo and specs
5. iOS app build, then `VoAI-Android`

## 1. VoAI-core (new repo)
- Moves from `web/`: `js/core/`, `strings.json`, the core tests, and the pill-count logic now in `js/io/vision.js` (`countFrames`, `readOriented`, `reliableCount`, `unrotate`).
- Each tagged release has two files: an npm tarball (web) and one bundled `voai-core.js` with all languages inside (iOS, Android). Every consumer pins a version.
- `docs/host-ports.md` lists what each app must supply (camera capture, speech, timers, network, dial, haptics), the View shape and the OCR page shape.
- Web imports from the package. Tests that compare it with the backend stay in this repo.
- First task, a throwaway check: run the bundle in JavaScriptCore, including the `Intl` date and list formatting it uses. If this fails, we stop and rethink.
- Freeze other edits to `web/js/core/` during the move.

## 2. API contract: `docs/api/contract.md`
One table (API, description, request, response), then short request and response models.

| API | Description |
|---|---|
| `GET /api/status` | Which services and keys are available |
| `GET /api/cloud/status` | Whether cloud help has a key |
| `POST /api/agent` | Understand an utterance, word a reply, or read label text |
| `POST /api/tts` | Text to WAV speech |
| `POST /api/ocr` | Label photos to text lines with positions |
| `POST /api/vision/fallback` | Find and count strip pockets |
| `POST /api/cloud` | Surroundings and general questions |
| `POST /api/log` | App log entries |
| `WS /ws/stt` | Microphone audio in, transcripts out |

Rules written into the contract, so backend work never blocks apps:
- v1 changes are additive only. Apps ignore unknown fields.
- A breaking change gets a new path (`/api/v2/...`). v1 stays until the apps have moved.
- Every `{error}` reply has a fallback in the app.

Check: one backend test fails if a route in the app is missing from the doc.

## 3. Cloud deploy
- VM in Mumbai (`asia-south1`) running the released images (`docker-compose.release.yml`).
- Add a Caddy container for HTTPS. Firewall opens only 80 and 443. Keys stay in `.env` on the VM.
- Access gate in Caddy:
  - Apps send `Authorization: Bearer <APP_TOKEN>`.
  - Browsers get a password prompt, then a cookie, which also covers the WebSocket.
- One backend change: `/ws/stt` accepts a client with no `Origin`, as the POST routes already do (`speech.py`, `guard.py`).
- Docker log rotation on, because the backend logs heard speech and label text.
- Updates are manual: `docker compose pull && up -d`.
- Known limits: a token inside an app can be extracted, and rate limits are shared by all users. Fine for testing, not for a public launch.

## 4. VoAI-iOS (new repo)
Swift and SwiftUI, iOS 17 or later, OpenSpec with the same ground rules. One change per capability:

| Capability | Contents |
|---|---|
| core-bridge | Run `voai-core.js` in JavaScriptCore, implement the ports |
| server-client | The v1 contract, token, speech WebSocket (16 kHz PCM) |
| camera-and-reading | Capture, torch, guidance; Apple Vision when the server cannot read |
| voice | Speech in and out, on-device voice as fallback |
| screens | Designs in `docs/design/voai/`, VoiceOver |
| privacy-and-calls | Nothing stored but settings; emergency dialling |
| haptics | See below |

The app starts against a local backend or recorded replies, so it never waits for backend work.

## Haptics (iOS and Android)
Source: the spec you pasted on 9 December. It will be copied into the change so it no longer lives only in a chat log.

- **Shared, in `VoAI-core`:** cue names, when each fires, and the 120 ms and 150 ms silence buffers, through `ports.haptic(cue)` and `ports.stopHaptics()`. Web does nothing.
- **iOS:** Core Haptics, with haptics allowed during recording (iOS mutes them by default).
- **Android:** `VibrationEffect`, with a fallback for phones without amplitude control. Specced in `VoAI-core` until `VoAI-Android` exists.
- Built with the iOS app. This changes the earlier plan of waiting for the Android app.

Proposed, to agree when the haptics design is reviewed:
- Rule 1 (mic and speaker never together) conflicts with interrupting the app by speaking, which works today. Proposal: the motor never overlaps either; the mic stays open during speech with echo cancellation.
- Tilt, centring, distance and glare cues need detection the app may not have. Each cue ships only once its signal exists.
- Left out as not haptics: sending photo and location to a caregiver, saving medicines on the phone (conflicts with the current privacy rule), and volume-button shortcuts.

## Who does what
**You:**
- Create the Google Cloud project and add billing.
- Sign in with `gcloud auth login` when asked.
- Give a domain name if you have one (otherwise a free `sslip.io` address on a fixed IP).
- Say yes before I create the VM (it costs money) and before I copy the keys in `.env` to it.
- Give your go-ahead before I create each new public repo: `Saketh-77/VoAI-core` (step 1) and `Saketh-77/VoAI-iOS` (step 4).

**Me:** install `gcloud`, create the VM, fixed IP and firewall, install Docker and Caddy, deploy and verify. If the released images cannot be pulled, I build them on the VM from the public repo.

## After approval
1. Save this design to `docs/superpowers/specs/2026-12-10-mobile-apps-design.md`.
2. Propose the `core-module` OpenSpec change for `VoAI-core`, for your review.
3. Work in a git worktree (another session uses the main folder) and take the write lock.

## Verification
- **Contract:** the route test passes; each documented example is replayed against the local backend.
- **Deploy:** without token or password, every route and the socket are refused; with them, `/api/status` and a spoken round trip work from a phone.
- **Core:** its tests pass in `VoAI-core`; web tests and Docker build pass using the pinned release; the bundle runs in JavaScriptCore.
- **iOS specs:** `openspec validate --all --strict` and the rules check pass.

## Added on 2026-12-10: one repository per product part
- Each repository owns the specs, design and code for its own features: the core, the web app with the backend, and each mobile app. `docs/where-to-work.md` (here and in the core) says where a new feature goes.
- Each repository's `docs/architecture/c4.md` carries the same overall part (system context and containers), then its own component and flow diagrams. VoAI-iOS and VoAI-Android start with both.
