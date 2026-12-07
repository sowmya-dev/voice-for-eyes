# Proposal: pill-count-flow

## Why
Asked how many tablets are left, the app answers "I can't count the tablets. Please ask someone to count them." on strips it should be able to count, such as a clear-pocket strip of 10 with 4 green capsules left. Today that one sentence stands for at least four different causes (the counting service is not working, the model found nothing it was sure of, two camera frames gave different numbers, or too few sharp frames), so neither the person nor the team can tell what to fix, and the person is asked to show the strip again even when that cannot help. A person who cannot see the strip needs a count they can trust, or a clear reason there is none.

## What Changes
- Pockets the model marks as holding a pill (`pill_present`) or empty (`no`) are accepted at a confidence setting of their own. It starts at the same 0.7 as today and is lowered only when a measured photo shows real pills scoring under it.
- When the first two camera frames disagree, up to two more are asked, and a number is accepted only when it clearly wins. When the first two agree, nothing changes.
- When there is no count, the answer says why in plain words, and asks the person to show the strip again only when that can help (for example, turn it to the side where the tablets show).
- Every strip check writes one log line with the confidence of each pocket found and each one dropped, so the next failure can be read, not guessed.
- A count is never guessed: no number is better than a wrong one.

## Capabilities

### New Capabilities
- `pill-count-flow`: see [`specs/pill-count-flow/spec.md`](specs/pill-count-flow/spec.md).

### Modified Capabilities
None yet. Once the decisions in `design.md` are agreed, these sentences in the not-yet-archived `label-image-processing` are edited in place, as G3 asks: "Predictions below 0.7 confidence SHALL be ignored" (Strip model chain) for the two pocket classes, and "only when both frames give the same number" (Colour frames for counting). The "ask at most once" rule of `failure-recovery: Whole strip for a count` is not changed.

## Impact
Builds on `label-image-processing` (Colour frames for counting, Strip model chain, Count needs a full pocket), `failure-recovery` (Whole strip for a count) and `missing-key-banner` (Missing key banner, which already names tablet counting when the Roboflow key is missing). Touches `backend/app/strips.py`, `web/js/io/vision.js`, `web/js/core/assistant.js`, `web/js/core/templates.js` and `.env.example`. Not covered: retraining the Roboflow model on more strips, strips whose pills are hidden by opaque foil, and the SAM 3 and Molmo detectors. This comes from a user request on 2026-12-06, not from the problem statement. See [`openspec/traceability.md`](../../traceability.md).
