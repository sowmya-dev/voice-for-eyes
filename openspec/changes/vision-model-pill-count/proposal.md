# Proposal: vision-model-pill-count

## Why
Asked how many tablets are left, the app still cannot count the clear-pocket strip of 10 with 4 green capsules left. The `pill-count-flow` gate (2026-12-06) showed the trained Roboflow model finds no pocket on it at any confidence, and the user's retrained model did not help: it has not learned pill pockets, so no threshold fixes it, only much more labelled data or a different model. SAM 3 finds the right 4 but scores them where used pockets also score. On 2026-12-07 photos of the same kind (blurry, hand-held, clear and foil sides, softgels, round tablets, a 6×5 strip, oval strips with dummy slots) were read correctly by a general vision-language model that looked at the whole strip, worked out its grid of pockets and decided each pocket as holding a pill or empty. The server has no GPU, so a vision model cannot run inside the container; a free model reached over the network can. A person who cannot see the strip needs that kind of reading, while still never being told a guessed number.

## What Changes
- A new pocket detector, chosen with `POCKET_DETECTOR=vlm`: a free vision-language model on OpenRouter, reached with the `OPENROUTER_API_KEY` the app already uses, reads the strip pocket by pocket and answers in a fixed structured form (strip side, rows, columns, and each pocket as pill, empty or unclear).
- Before the photo is sent, the server prepares it for counting, in colour: it crops and straightens the strip, evens out the brightness, sharpens lightly and sizes it. This is its own step for counting, not the label-reading cleanup, which is left as it is. A frame too blurry to read is not sent.
- Only the photo and a fixed instruction leave the server (user, 2026-12-07). No question, label text or history is sent.
- The server turns the answer into the result every pocket detector already gives, with its own count, so the browser's frame vote, reasons and requests work unchanged.
- No count is given when the model is unsure of any pocket, sees the foil side, sees more than one strip or none, or answers in a form that does not add up. No number is better than a wrong one.
- Each reading writes the existing `flow=strip` log line with the grid, the pills, the empty and unclear pockets and the reason, with no image, key or model text.
- It is never the default. It becomes the recommended detector only after it passes the accuracy gate in `design.md`.

## Capabilities

### New Capabilities
- `vision-model-pill-count`: see [`specs/vision-model-pill-count/spec.md`](specs/vision-model-pill-count/spec.md).

### Modified Capabilities
None yet. If the decisions in `design.md` are agreed, the line `tablet_counting: 'roboflow'` covered by the not-yet-archived `missing-key-banner` (Key status, Missing key banner) is edited in place, as G3 asks, so the banner names the key of the detector in use (Open decision 1).

## Impact
Builds on `pill-count-flow` (Count by vote across frames, Reason for no count, Count log), `label-image-processing` (Strip model chain) and `platform-and-privacy` (Swappable vision engines). Touches `backend/app/strips.py`, new `backend/app/pocket_reader.py` and `backend/app/strip_prep.py`, `.env.example` and new backend tests. No browser change is needed, and `web/js/io/cleanup.js` is not touched. `rates.json` needs no change: the existing `openrouter` entry reads each call's cost from the reply. Not covered: training a detector of our own (RF-DETR, PaliGemma, Florence-2; a later change if this one fails its gate), strips whose pills are hidden by opaque foil, and the Roboflow and SAM 3 detectors. This comes from a user request on 2026-12-07, not from the problem statement. See [`openspec/traceability.md`](../../traceability.md).
