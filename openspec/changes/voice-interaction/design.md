# Design: voice-interaction

## Context
This change owns the session and the order of the pipeline. Other changes plug stages into it. `web/index.html` today only starts a camera preview from a button. See [`proposal.md`](proposal.md) for the motivation.

**As built (2026-11-28):** Utterance boundaries come from Sarvam's voice detection. `web/js/core/assistant.js` is the one pipeline; every answer passes `safety.evaluate` before it is spoken. The contract between the assistant and the screens is the `View` in `web/js/core/contract.js` (screen, spoken text, label tiles, risk, retry attempt, direction, dial); screens render only from it and tests check every view against it. Replies the microphone hears from the speaker are dropped by a word-overlap echo guard. Since 2026-11-28 replies are Sarvam audio, which fades out on interruption; the browser-voice fallback can only stop at once. Interrupting with real speaker sound reaching the microphone is untested, so task 1.3 stays open. Task 1.5 needs a screen-reader test.

## Design decisions
All decisions are **Proposed**. None is agreed until we brainstorm this change.

### 1. One session state machine
- **Status:** Proposed
- **Plain English:** One place decides what the app is doing, so speaking never switches off the camera or microphone.
- **Pseudo-technical:** `state in {idle, listening, hearing, processing, speaking}; capture stays on in every state except idle; mute drops audio before VAD`

### 2. Interruption cancels the turn
- **Status:** Proposed
- **Plain English:** Speaking over an answer no longer cuts it off. "Stop", an emergency or a command does; another question waits its turn. This is decided by VoAI-core (`question-queue`, `speaker-queues`).
- **Pseudo-technical:** `on transcript.final: core.hear(sentence, speaker)` ; `core: stop|emergency|command -> fadeOut ; else -> queue`

### 3. Pipeline as a list of stages
- **Status:** Proposed
- **Plain English:** Every answer goes through the same steps, so none can skip the safety rules.
- **Pseudo-technical:** `for stage in [vad, lid, stt, image, ocr, crossCheck, intent, rules, compose, speak, memory]: ctx = stage(ctx); only the speak stage may produce sound`

### 4. Keyword routing
- **Status:** Proposed
- **Plain English:** Fixed word lists per language decide the intent, so the result is predictable.
- **Pseudo-technical:** `intent = first rule in table[lang] matching normalise(text), else "unknown"; rule order breaks ties`

### 5. Keyword rules are the fallback
- **Status:** Agreed (user, 2026-11-29: "We cannot hard define responses and dialogues, that's the whole point we use sarvam model")
- **Plain English:** Sarvam's conversational model now understands what the user says (see `conversational-agent`). The keyword rules stay for when it cannot be reached: no key, no network, an error or a slow reply. They also learn acknowledgements, so "understood" or "sare" offline gets "Okay." instead of "I couldn't hear that clearly". Emergency words are still checked first, before any model, so help is never delayed.
- **Pseudo-technical:** `urgent(text) -> safety path at once; else agent.decide(...) ?? route(text); route(): ... acknowledgement(text) in (understand | agree | filler) -> 'acknowledge' (before 'yes')`

### 6. Asking for the name
- **Status:** Agreed (user, 2026-11-29: "In English, if I ask \"What is the name of the tablet\", it is not able to understand")
- **Plain English:** "What is the name of the tablet?" matched no keyword rule, so without the model it was treated as noise. The app the user tested was built on 2026-11-28, before the conversation model, so only the rules answered. The model understands the question (checked live on 2026-11-29: "What is the name of the tablet" and "tablet name enti?" both came back as "what is this medicine"). The rules now also know a name question: a word for "name" or "called" with a medicine word or "this" or "it", in English, Hindi, Telugu and Kannada. "What is your name?" is not one.
- **Pseudo-technical:** `NAME = rx('\\bname\\b', '\\bcalled\\b', 'naam', 'नाम', 'peru', 'perenti', 'పేరు', 'hesaru', 'ಹೆಸರು'); route(): ... before GENERAL: NAME.test(t) and (MEDICAL.test(t) or /\\b(this|it|that|idi|yeh|ye|ee|idu)\\b/.test(t) or a native word for this) -> identify/all`

## High-level architecture flow
```text
Open app -> [capture on] -> mic -> VAD -> LID -> STT -> image -> OCR -> cross-check
                                                                          |
 memory <- speech <- response composer <- rule engine <- intent router <--+
    new speech at any point: the core cuts in (stop, emergency, command) or queues it
```

## Low-level component design
| Component | Responsibility | Interaction |
|---|---|---|
| SessionController | owns state, turnId and mute | starts CaptureManager; receives VAD events |
| CaptureManager | camera stream, microphone stream, torch | gives frames and audio to the pipeline |
| Pipeline | runs stages in order with a TurnContext | checks turnId between stages |
| IntentRouter | matches keyword tables | reads Utterance, writes Intent |

## Data contracts
Proposed. A type used by several changes is defined once, in the change that owns it.

```text
SessionState = { state: 'idle'|'listening'|'hearing'|'processing'|'speaking', turnId: int, muted: bool, torch: 'on'|'off'|'unsupported' }
Utterance    = { id: string, turnId: int, text: string, lang: BCP47, confidence: 0..1, source: 'local'|'cloud', startedAt: ms, endedAt: ms }
Intent       = { name: 'identify'|'safety'|'dose'|'general'|'scene'|'yes'|'language'|'unknown', utteranceId: string, matched: string|null }
TurnContext  = { turnId: int, utterance?: Utterance, intent?: Intent, label?: LabelReading, response?: ResponsePlan }
```

## Tool schemas
```text
camera.start() -> { frames: stream<Frame>, torchSupported: bool }
camera.setTorch(on: bool) -> { ok: bool }
vad.listen(audio) -> events: speechStart | speechEnd{ audio }
intent.route(Utterance) -> Intent
```

## Agent flow
The agent is a deterministic orchestrator, not a language model. open -> start capture -> wait for speechStart -> on speechEnd run the pipeline -> speak -> return to listening.

## Open decisions
- R3: there is no count intent among the eight. Recommendation: add `count`.

## Risks
- Browsers may block capture or sound before a user action. Mitigation: one tap anywhere starts both.
- The app may hear its own speech as an interruption. Mitigation: browser echo cancellation, and test on a phone speaker.
