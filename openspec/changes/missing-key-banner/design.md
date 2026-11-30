# Design: missing-key-banner

## Context
Every key in `.env` is optional (`platform-and-privacy: Runs with Docker and no keys`). Checked on 2026-11-30 from a fresh copy with no `.env`: the main page loads, no key reaches the backend container, `/api/status` reports every keyed feature off, and the start-up health check logs Sarvam, Google and Roboflow as `not_set` with no error. Without a key each step already falls back or says it cannot help; this change only makes that visible. See [`proposal.md`](proposal.md) for the motivation.

**As built (2026-11-30):** `web/js/core/keybanner.js` (`KEY_OF`, `createKeyBanner`, `bannerText`), five `ports.using` calls in `assistant.js`, `stepUsed` in `app.js`, `keyBanner()` in `render.js`, `keys` in `backend/app/main.py`. Tests in `web/test/keybanner.test.js` and `backend/tests/test_api.py`; the web suite (333) and backend suite (117) pass, and the 320 earlier web tests pass unchanged. Checked in headless Chromium with no keys: a microphone tap shows the banner within a second, spoken replies join it, it slides away about 5 seconds after the last step, reduced motion removes the slide, no page errors.

What each step does without its key (unchanged by this change):

| Step | Key | Without the key today |
|---|---|---|
| Voice input | Sarvam | never starts; the main screen says "The speech key is not set." |
| Understanding your question | Sarvam | keyword rules (`conversational-agent: Rules when the model is unavailable`) |
| Spoken replies | Sarvam | the browser's own voice |
| Label reading | Google Cloud Vision | the on-device reader |
| Tablet counting | Roboflow | no count; the app says it cannot count |
| Describing surroundings, general questions | OpenRouter | the offline sentence (`cloud-assistance: Missing cloud key`) |

## Design decisions

### 1. The status says which keys are set
- **Status:** Agreed (user, 2026-11-30)
- **Plain English:** The browser cannot tell "key missing" from "service down" or "switched off in settings" with today's status: `health` reads `unchecked` when health checks are off, and the device label reader can be chosen on purpose. So the app server also says, for each of the four keys, yes or no. It never sends a key. When the server cannot be reached, nothing is reported as missing, because the browser does not know.
- **Pseudo-technical:** `status()["keys"] = {s: bool(env(k)) for s, k in {**health.KEYS, "openrouter": "OPENROUTER_API_KEY"}.items()}`; browser `NOTHING.keys = {}`; missing means `status.keys[key] === false`, never `undefined`. `platform-and-privacy: Swappable vision engines` ("The browser SHALL learn only which engines are in use") is edited in place to add "and whether each key is set, never a key".

### 2. Every keyed step shows the banner
- **Status:** Agreed (user, 2026-11-30)
- **Plain English:** Steps that fall back (understanding, spoken replies, label reading) show the banner too, not only steps that cannot run. With no Sarvam key, almost every request shows it. Only steps the user asked for count: counting in the background after a label is read, and getting voices ready at start-up, show nothing.
- **Pseudo-technical:** `using(op)` is called at the start of `decide()`, at the one `ports.say` call, at the one `ports.capture` call, at the start of `count()`, at the start of `cloud()` (`scene -> surroundings`, `general -> general_questions`), and on a microphone tap or unmuting in `app.js`; never from `countInBackground()` or `prepareVoice()`.

### 3. One combined banner
- **Status:** Agreed (user, 2026-11-30)
- **Plain English:** One request can touch several missing keys. They share one banner, each named once, joined the way the language joins a list ("a, b and c"). Any new step while it shows is added and the 5 seconds start again, so the banner never flickers between messages.
- **Pseudo-technical:** `createKeyBanner(...)(op): if keys()[KEY_OF[op]] !== false: return; shown = unique([...shown ?? [], op]); restart the 5 s timer; onChange(shown)` (in `app.js`, `onChange` sets `ui.banner` and redraws; when the timer fires it is set to null); text = `bannerText(ops, t, bcp47)` = `t.keyBanner.replace('{operations}', new Intl.ListFormat(bcp47, { type: 'conjunction' }).format(ops.map(op => t[NAME_OF[op]])))`.

### 4. Screen readers announce it; the app's voice does not
- **Status:** Agreed (user, 2026-11-30)
- **Plain English:** The people using this app often cannot see a sliding banner. It is a polite live status, so a screen reader reads it after what it is saying. The app's own voice does not say it, so answers are not interrupted, and the answers already say when something cannot be done. It never takes focus or blocks a tap.
- **Pseudo-technical:** two elements present from page load (a live region added later is often not announced): `#keyBanner` (`aria-hidden="true"`, the visual slide, keeps its text while it slides away) and `#keyStatus` (`class="sr-only" role="status" aria-live="polite" aria-atomic="true"`, set when shown and emptied when hidden, so a later banner is announced again); `pointer-events: none` on the banner.

### 5. The assistant reports steps; the app knows the keys
- **Status:** Agreed (user, 2026-11-30)
- **Plain English:** The assistant does not learn about keys. It says "I am about to do label reading" through one new port; the app decides whether a key is missing and shows the banner. This keeps the core testable without a server, and keeps keys out of the conversation logic.
- **Pseudo-technical:** new port `using(op: Operation) -> void`; the test helpers record each call in `used`; `KEY_OF`, `NAME_OF` and the banner state live in `web/js/core/keybanner.js` so they are tested without a browser (`app.js` cannot be loaded in a test); `app.js` wires it to `status.keys` and wraps it in `try/catch`, so a fault in the banner never reaches the conversation.

### 6. Looks like the notices, slides from the top
- **Status:** Agreed (user, 2026-11-30)
- **Plain English:** The banner uses the colours of the existing warning notices, sits over the top of the screen without moving anything below it, and slides down in about a quarter of a second. With reduced motion it simply appears and goes.
- **Pseudo-technical:** `.key-banner { position: fixed; top: 0; inset-inline: 0; margin: 8px auto; max-width: 560px; background: var(--warn-bg); border: 2px solid var(--warn); transform: translateY(-120%); transition: transform .25s }`, `.key-banner.shown { transform: none }`, `@media (prefers-reduced-motion: reduce) { .key-banner { transition: none } }`. Colours only from `tokens.css`, as `strings.test.js` checks.

### 7. Wording in four languages; existing notices stay
- **Status:** Agreed (user, 2026-11-30)
- **Plain English:** One sentence and seven operation names, in English, Hindi, Telugu and Kannada, added to `web/strings.json`. The design export's strings are not touched. The existing "speech key is not set" and "cloud key is not set" notices stay as they are.
- **Pseudo-technical:** see Data contracts.

## High-level architecture flow
```text
.env -> backend status(): keys {sarvam, google, roboflow, openrouter} (yes/no only)
                                   |
browser getStatus() -> status.keys
                                   |
user request -> assistant step -> ports.using(op) -> app stepUsed(op) -> keybanner
                                                       | key set: nothing
                                                       | key missing: add op to banner, restart 5 s
                                                       v
                                         renderer -> #keyBanner (slides down, live status)
assistant step goes on as today (fallback or "cannot" reply)
```

## Low-level component design
| Component | Responsibility | Interaction |
|---|---|---|
| `backend/app/main.py` `status()` | adds `keys`, yes or no per key | reads `env()` and `health.KEYS` |
| `web/js/io/api.js` | `NOTHING.keys = {}` when the server is unreachable | `getStatus()` |
| `web/js/core/assistant.js` | calls `ports.using(op)` at each keyed step | no key knowledge |
| `web/js/core/keybanner.js` | `KEY_OF`, banner state and 5 s timer (`createKeyBanner`), the sentence (`bannerText`) | `keys()`, `timer()`, `onChange()` |
| `web/js/app.js` | `stepUsed(op)`: the guarded port; a microphone tap or unmuting reports `voice_input` | `status.keys`, `ui.banner`, `redraw()` |
| `web/js/ui/render.js` | `keyBanner()`: writes the text, toggles `shown`, fills the status line | `#keyBanner`, `#keyStatus` |
| `web/index.html`, `web/styles.css` | the two elements and the slide | tokens only |
| `web/strings.json` | sentence and operation names, four languages | `t.keyBanner`, `t.keyOp*` |

## Data contracts
```text
GET /api/status -> { voice, cloud, visionFallback, textReader, agent, health,
                     keys: { sarvam: bool, google: bool, roboflow: bool, openrouter: bool } }

Operation = 'voice_input' | 'understanding' | 'spoken_replies' | 'label_reading'
          | 'tablet_counting' | 'surroundings' | 'general_questions'
KEY_OF  = { voice_input: 'sarvam', understanding: 'sarvam', spoken_replies: 'sarvam',
            label_reading: 'google', tablet_counting: 'roboflow',
            surroundings: 'openrouter', general_questions: 'openrouter' }
ui.banner = Operation[] | null
```

| String key | en | hi | te | kn |
|---|---|---|---|---|
| `keyBanner` | Key not set to perform {operations}. | {operations} के लिए की सेट नहीं है। | {operations} కోసం కీ సెట్ చేయలేదు. | ಕೀ ಹೊಂದಿಸಲಾಗಿಲ್ಲ: {operations}. |
| `keyOpVoiceInput` | voice input | आवाज़ इनपुट | వాయిస్ ఇన్‌పుట్ | ಧ್ವನಿ ಇನ್‌ಪುಟ್ |
| `keyOpUnderstanding` | understanding your question | आपका सवाल समझना | మీ ప్రశ్నను అర్థం చేసుకోవడం | ನಿಮ್ಮ ಪ್ರಶ್ನೆಯನ್ನು ಅರ್ಥಮಾಡಿಕೊಳ್ಳುವುದು |
| `keyOpSpokenReplies` | spoken replies | बोलकर जवाब | మాట్లాడి ఇచ్చే సమాధానాలు | ಮಾತಿನ ಉತ್ತರಗಳು |
| `keyOpLabelReading` | label reading | लेबल पढ़ना | లేబుల్ చదవడం | ಲೇಬಲ್ ಓದುವುದು |
| `keyOpTabletCounting` | tablet counting | गोलियाँ गिनना | మాత్రలు లెక్కించడం | ಮಾತ್ರೆ ಎಣಿಕೆ |
| `keyOpSurroundings` | describing surroundings | आसपास का वर्णन | చుట్టుపక్కల వివరణ | ಸುತ್ತಮುತ್ತಲಿನ ವಿವರಣೆ |
| `keyOpGeneralQuestions` | general questions | सामान्य सवाल | సాధారణ ప్రశ్నలు | ಸಾಮಾನ್ಯ ಪ್ರಶ್ನೆಗಳು |

## Tool schemas
```text
ports.using(op: Operation) -> void      // assistant -> app; never throws, never awaited
```
No new server route; `/api/status` gains one field.

## Agent flow
request -> `decide()` reports understanding -> intent -> label: `capture()` reports label reading; count: `count()` reports tablet counting; scene or general: `cloud()` reports its operation -> reply: `ports.say` reports spoken replies. Each report: key set, nothing; key missing, the operation joins the banner and the 5 seconds restart. The conversation agent and the cloud prompts are unchanged.

## Open decisions
- The Hindi, Telugu and Kannada wording above needs a native speaker's check, as the other fixed lines had. Recommendation: build with it, correct the strings after the check.

## Risks
- With no Sarvam key nearly every request shows the banner (accepted in decision 2).
- A team that switches a service off on purpose (`TEXT_READER=device`, `POCKET_DETECTOR=none`, `CONVERSATION=rules`) and also leaves its key out still sees the banner for that step. The sentence stays true (the key is not set), so this is accepted.
- A screen reader reads the banner after the reply that is being spoken by the app, which can overlap with the app's voice for screen-reader users.
