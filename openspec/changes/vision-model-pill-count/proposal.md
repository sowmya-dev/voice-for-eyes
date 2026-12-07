# Proposal: vision-model-pill-count

## Why
Asked how many tablets are left, the app still cannot count the clear-pocket strip of 10 with 4 green capsules left. The `pill-count-flow` gate (2026-12-06) showed the trained Roboflow model finds no pocket on it at any confidence, and the user's retrained model did not help: it has not learned pill pockets, so no threshold fixes it, only much more labelled data or a different model. SAM 3 finds the right 4 but scores them where used pockets also score. On 2026-12-07 photos of the same kind (blurry, hand-held, clear and foil sides, softgels, round tablets, a 6×5 strip, oval strips with dummy slots) were read correctly by a general vision-language model that looked at the whole strip, worked out its grid of pockets and decided each pocket as holding a pill or empty. The server has no GPU, so a vision model cannot run inside the container; a model reached over the network can. Measured on 2026-12-07 on 8 of the user's photos, Gemini 3 Flash (paid, about $0.0014 a call) read the strips far better than the free models (see `design.md`, Context). A person who cannot see the strip needs that kind of reading, while still never being told a guessed number.

## What Changes
- A new pocket detector, chosen with `POCKET_DETECTOR=vlm`: a vision-language model on OpenRouter, paid Gemini 3 Flash first and two free models after it, reached with the `OPENROUTER_API_KEY` the app already uses, reads the strip pocket by pocket and answers in a fixed structured form (strip side, rows, columns, and each pocket as pill, empty or unclear).
- Before the photo is sent, the server prepares it for counting, in colour: it crops and straightens the strip, evens out the brightness, sharpens lightly and sizes it. This is its own step for counting, not the label-reading cleanup, which is left as it is. A frame too blurry to read is not sent.
- Only the photo and a fixed instruction leave the server (user, 2026-12-07). No question, label text or history is sent.
- The server turns the answer into the result every pocket detector already gives, with its own count, so the browser's frame vote, reasons and requests work unchanged.
- No count is given when the model is unsure of any pocket, sees the foil side, sees more than one strip or none, or answers in a form that does not add up. No number is better than a wrong one.
- Each reading writes the existing `flow=strip` log line with the grid, the pills, the empty and unclear pockets and the reason, with no image, key or model text.
- Asked how many tablets there are or are left, the assistant counts at once and does not read the name or expiry first. It reads the label only when a detector sees used pockets but not how many the strip holds, to take the printed pack size.
- The missing-key banner names the key of the detector in use: Roboflow's, or OpenRouter's with `vlm`.
- It is never the default. It becomes the recommended detector only after it passes the accuracy gate in `design.md`. No photo is stored and the person is not asked to confirm the count in this change.

## Capabilities

### New Capabilities
- `vision-model-pill-count`: see [`specs/vision-model-pill-count/spec.md`](specs/vision-model-pill-count/spec.md).

### Modified Capabilities
`missing-key-banner` (not yet archived) is edited in place, as G3 asks: Key status and Missing key banner now name the key of the detector in use (design decision 10). The new requirement "Count without reading the label" changes no existing requirement: none says the label is read before a count.

## Impact
Builds on `pill-count-flow` (Count by vote across frames, Reason for no count, Count log), `label-image-processing` (Strip model chain) and `platform-and-privacy` (Swappable vision engines). Touches `backend/app/strips.py`, new `backend/app/pocket_reader.py` and `backend/app/strip_prep.py`, `.env.example` and new backend tests. Also touches `web/js/core/assistant.js` (the count flow), `web/js/core/keybanner.js` and `backend/app/main.py` (the status), and the browser's vote, reasons and requests stay as they are; `web/js/io/cleanup.js` is not touched. `rates.json` needs no change: the existing `openrouter` entry reads each call's cost from the reply. Not covered: training a detector of our own (RF-DETR, PaliGemma, Florence-2; a later change if this one fails its gate), strips whose pills are hidden by opaque foil, and the Roboflow and SAM 3 detectors. This comes from a user request on 2026-12-07, not from the problem statement. See [`openspec/traceability.md`](../../traceability.md).
