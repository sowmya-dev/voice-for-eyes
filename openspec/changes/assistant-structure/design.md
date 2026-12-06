# Design: assistant-structure

## Context
Issue #5, section 4. `createAssistant` is one closure with about 50 functions sharing one `state`; `app.js` holds the ports and the app state; the language list is written in six files; `ocr.py` makes the same engine choice twice. See [`proposal.md`](proposal.md).

## Design decisions
All Agreed (user, 2026-12-06: "implement every section").

### 1. Modules share one context object
- **Status:** Agreed
- **Plain English:** Each module is a function that gets the shared state and the other modules' functions and returns its own. Modules call each other through that object when they run, so two that need each other do not trip over load order.
- **Pseudo-technical:** `ctx = {ports, state, ...helpers}; Object.assign(ctx, createAgentClient(ctx), createLabelSession(ctx), createOffers(ctx)); answers.js: pure functions, imported`

### 2. Ports in `ports.js`
- **Status:** Agreed
- **Plain English:** The object of things the assistant uses (speech, camera, logging) is built by a function that gets the app's pieces.
- **Pseudo-technical:** `createPorts({tts, stt, vision, log, flags, ui, settings, status, redraw, ...}) -> ports`

### 3. One list per side, agreement tested
- **Status:** Agreed
- **Plain English:** Languages are written once in `config.py` and once in `language.js`; everything else reads them. A test reads both files and fails if they differ. The same test checks the model's actions against the browser's topics, and that both medical-word rules contain the core words (the two rules apply to different texts, so their full lists differ on purpose).
- **Pseudo-technical:** `config.py: Language = Literal[tuple(LANGUAGE_NAMES)]; language.js LANGUAGES; web/test/shared.test.js reads backend/app/*.py with a regex and compares`

### 4. One text reader choice
- **Status:** Agreed
- **Plain English:** `read_label` and `text_reader` both ask one function which reader is configured.
- **Pseudo-technical:** `configured_reader() -> name; text_reader(): usable? name : 'device'`

### 5. Three service classes
- **Status:** Agreed
- **Plain English:** Sarvam chat, Google Cloud Vision and OpenRouter each get a small class that knows its URL and how it takes its key, and posts through the shared client.
- **Pseudo-technical:** `class RestService: url, auth(key) -> headers; async post(key, body, timeout) -> response via HttpClient.get()`

## High-level architecture flow
```text
app.js -> createPorts -> createAssistant -> [answers | agent client | label session | offers] sharing one ctx
```

## Low-level component design
| Component | Responsibility | Interaction |
|---|---|---|
| `answers.js` | pure answer writing | imported by the assistant |
| agent client | words, decide, second reader | `ctx.ports.agent` |
| label session | capture, read loop, new strip, counting | `ctx.ports.capture` |
| offers | readyOffer, offerNext | `ctx.deliver`, `ctx.words` |
| `ports.js` | builds the ports | `app.js` |

## Data contracts
None change.

## Tool schemas
None change.

## Agent flow
Unchanged.

## Open decisions
- **Rate limits and health are per process** (`guard.py`, `health.py` module state): right with the one worker used today, per worker with more. Noted in `guard.py`; not changed.

## Risks
- A moved function that still names a variable from the old closure fails only when that path runs; the existing 340+ tests and a no-undefined-names lint on the new modules are the check.
