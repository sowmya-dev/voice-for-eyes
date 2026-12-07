# Design: vision-model-pill-count

## Context
The problem: the app cannot count the clear-pocket strip of 10 with 4 green capsules left. See [`proposal.md`](proposal.md) and the gate result in [`pill-count-flow/design.md`](../pill-count-flow/design.md): the trained Roboflow model finds no pocket on it at any confidence, and SAM 3 finds the 4 pills at 0.54-0.55, the same range as used pockets. The user then retrained the model with `pill_present` and `no` data and reports it still does not work (2026-12-07, not reproduced here: the retrained model's id and a log line were not seen). The agreed reading (user, 2026-12-07) is that the model has not learned pill pockets, so no threshold fixes it; only much more labelled data or a different model will.

**What was checked on 2026-12-07, and what was not:**
- Seven phone photos sent by the user (WhatsApp copies, 720×1280) and two stock photos were read **by eye by a vision-language model (Claude Opus 5.5) in a chat**, not through this app and not through OpenRouter. It named each strip's layout and decided each pocket. Its counts: green softgels 2×5: 4 (the strip above); oval strip with 2 dummy slots: 2; the same kind of strip, full: 4; red 6×5: 29 (bottom-right pocket broken); blue 2×5: 6; orange 2×5: 8; Evion, foil side: no count (the pills cannot be seen). **The user has not yet confirmed these counts**, and no photo has been read by any free model through code. This is the only evidence for decision 1, and it is a different, stronger model than the free ones proposed here, so it says little about them. That is why decision 5 is a gate.
- Sharpness of the same photos (variance of the Laplacian on the centre, at 720 px wide): 11, 15, 32, 59, 75, 132 and 359. The plain blue strip scored 15 yet was easy to count, so a sharpness bar alone would refuse good photos; it is therefore set low (12) and is only a floor. The `unclear` pocket and the frame vote do the rest.
- The two stock photos carry a watermark and are not used for any measurement.
- The server runs on CPU only (user, 2026-12-07), so no model runs inside the container. The OpenRouter free tier, as reported by third-party pages read on 2026-12-07, allows 20 requests a minute and 50 a day until $10 of credits have ever been bought, then 1,000 a day; failed attempts count; free models rotate out without notice. These figures come from OpenRouter's limits page and write-ups of it, not from a call made for this change.
- OpenCV is already in the backend image: `inference-sdk` depends on `opencv-python` and the `Dockerfile` installs its system libraries.
- **Not checked:** any free model on a pocket photo, the time a call takes, whether free providers keep the prompts they receive, and any photo taken through the app's camera.

## Design decisions

### 1. A vision-language model reads the strip pocket by pocket
- **Status:** Proposed
- **Plain English:** Roboflow's model only knows the strips it was trained on, and SAM 3 cannot tell a used pocket from a full one by its score. A general vision-language model can look at the whole strip, see its layout (a 2×5 strip, a 6×5 strip, an oval strip with two dummy slots), and decide each pocket in turn, as a person would. That is what read the user's photos correctly in a chat. It becomes one more pocket detector, chosen in settings, so nothing else in the app changes.
- **Pseudo-technical:** `POCKET_DETECTORS["vlm"] = Engine(vlm_problem, pocket_reader.read_pockets)`; `pick("POCKET_DETECTOR", ...)` keeps `roboflow` as the default; `vlm_problem = "key_not_set" if not OPENROUTER_API_KEY else None` (OpenRouter is not in `health.SERVICES`, so there is no `down`).

### 2. Free OpenRouter models, tried in order
- **Status:** Proposed
- **Plain English:** The server has no GPU, so the model has to run elsewhere. The app already has an OpenRouter key and a client for it, and the user agreed that the photo may go to a free model (decision 6). The first two models of `cloud.py` that can see images are the starting list; they are not yet known to read pockets, which is what the gate (decision 5) finds out. `openrouter/free` is left out: it routes to whichever free model is available, which may not see images. A model that fails (error, rate limit, or an answer that is not JSON) hands over to the next; a model that reads the strip and says it is unsure is final, so a second model is never used to overrule a refusal.
- **Pseudo-technical:** `POCKET_VLM_MODELS = env list, default ["google/gemma-4-31b-it:free", "nvidia/nemotron-3.5-super-vl:free"]`; `for model in models: code, text = await ask(model, image); if code == 200 and find_json(text): return it; if code == 429: limited = True; else continue`; `POST https://openrouter.ai/api/v1/chat/completions` through the shared `cloud.OPENROUTER` `RestService` (one shared client, `shared-clients-and-timeouts`); timeout 12 s per model, the browser waits 15 s, so a second model is tried only while time remains: `deadline = start + 13`.

### 3. One JSON answer form, checked by the server
- **Status:** Proposed
- **Plain English:** Free text could hold a number in any form, or none. The model is told to answer with one JSON object: the side shown, how many strips, the rows and columns, and every pocket as pill, empty or unclear. Free models do not all support a forced tool call, so the form is asked for in the instruction and checked by the server; an answer that is not valid is `bad_answer` and gives no count. The instruction tells the model not to count dummy slots (the small blank bumps on oval strips) and to mark a pocket `unclear` rather than guess. Temperature 0 keeps the answer as steady as the model allows.
- **Pseudo-technical:** `body = {model, temperature: 0, max_tokens: 1024, messages: [{role: "system", content: PROMPT}, {role: "user", content: [{type: "text", text: "Read this strip."}, {type: "image_url", image_url: {url: "data:image/jpeg;base64," + prepared}}]}]}`; `find_json(text)`: the first balanced `{...}` in the reply (a code block or a lead-in sentence is allowed); validated against the schema below with `json` only, no extra library.

### 4. Never a guessed number, and the browser's existing reasons
- **Status:** Proposed
- **Plain English:** A model can be wrong while sounding sure. Three checks stand between its answer and a spoken number. First, any pocket it is unsure of, the foil side, no strip or two strips, or a pocket list that does not add up to rows times columns gives no count at all. Second, the browser's frame vote (`pill-count-flow`) still needs two frames to agree. Third, the one request per strip and the honest final answer stay as they are. A refused reading returns no pockets, so the browser gives the reasons it already has: "show the side where the tablets show through clear plastic, hold it still in good light" for the foil side and for unsure pockets, and "show one strip" for two strips.
- **Pseudo-technical:** `check_answer(a) -> reason | None`: `bad_answer` (no JSON, or schema fails) | `foil` (side != "clear") | `strips` (strips != 1) | `inconsistent` (len(pockets) != rows*cols or a (row, col) repeats or is out of range) | `unclear` (any status == "unclear"). `to_result(a)`: reason -> `{strip: None, full: [], empty: [], strips: a.strips or 0}`; else `{strip: None, full: [{row, col}...], empty: [{row, col}...], count: n_pill, strips: 1}`. The browser's `sawPockets` is false for a refused reading, so `why` becomes `nothing_found` (or the `strips` request), as today.

### 5. Accuracy gate before it is recommended
- **Status:** Proposed
- **Plain English:** One reading in a chat is not proof, and the chat reader was a stronger model than the free ones. Before `vlm` is recommended in `.env.example`, each candidate free model is run through the app's own endpoint on the user's photos with known counts: the six counted photos above, then at least 30 more of the user's own (original phone photos, not WhatsApp copies), both sides, full, half-used and nearly empty strips. Each candidate is run with the colour preparation (decision 6) and without it, so the preparation proves its worth. A candidate passes only if it never gives a wrong number and gives a count on at least 4 of 5 clear-side photos. Any wrong number stops that candidate, and the photo is studied before anything else. If no free model passes, this change does not ship `vlm` as recommended, and the next step is a detector of our own (more labelled data), a separate change. This is a gate, not a task.
- **Pseudo-technical:** `gate: POCKET_DETECTOR=vlm POCKET_VLM_MODELS=<one model> STRIP_MIN_SHARPNESS=0 docker compose up -d --build; for each photo: POST /api/vision/fallback twice; record count (or none) and the flow=strip line; repeat with preparation off (a gate-only switch) ; pass = wrong == 0 and counted_clear / clear >= 0.8; stay inside 20 requests a minute and 50 a day (about 25 photos a day at two calls) or buy $10 of credits once (1,000 a day).`

### 6. Colour strip preparation, on the server, separate from label cleanup
- **Status:** Proposed
- **Plain English:** The label-reading cleanup (`web/js/io/cleanup.js`) turns frames grey, doubles their size and makes a black-and-white copy, which is right for text and wrong for counting, where pill colour is the strongest clue. So counting gets its own preparation, in colour, on the server, and the label cleanup is not touched. The server gets one frame per request, so it cannot average frames; the browser's two-frame vote does that job. The steps: skip a frame that is too blurry to read (the floor is low, 12, because a plain strip scores low yet reads well); find the strip's outline and crop and straighten it so the pills fill the picture (this matters most for a small model); even out brightness on the lightness channel only so colours stay true; sharpen lightly; shrink to at most 1024 pixels on the long side, never enlarge. If no outline is found, the whole frame is used.
- **Pseudo-technical:** `strip_prep.prepare(jpeg_bytes) -> {jpeg: bytes, sharpness: float, cropped: bool}`; `img = cv2.imdecode(...)`; `sharpness = laplacian_var(gray(centre half))` at a copy 720 px wide; `if sharpness < STRIP_MIN_SHARPNESS: return blurry`; outline: largest contour of an edge map or saturation mask whose area >= 20% of the frame, `cv2.approxPolyDP` -> 4 points -> `cv2.getPerspectiveTransform` + `warpPerspective`, else its bounding rectangle, else whole frame; `lab = cvtColor(BGR2LAB); L = CLAHE(clip=2.0, tile=8x8).apply(L)`; sharpen: `addWeighted(img, 1.3, GaussianBlur(img, sigma=2), -0.3, 0)` (weights Proposed, tested with and without in the gate); `scale = min(1, 1024 / max(h, w))`; `imencode(".jpg", quality 90)`. Runs in `run_in_threadpool`, as the other model calls do.

### 7. Privacy and cost
- **Status:** Agreed (user, 2026-12-07: "Yes, photo only")
- **Plain English:** With `vlm` chosen, strip photos go to a free model on OpenRouter, as label photos already go to Google and strip photos to Roboflow. Only the prepared photo goes, with a fixed instruction and no question, label text or history, and it goes through its own call, not `/api/cloud`, which keeps its medicine guard. It is off unless chosen. Whether a free provider keeps the prompts it receives is **not checked**, and is listed in Open decisions. Each call is metered like every other service. Free models report no cost; the use shows in the log report as calls and tokens.
- **Pseudo-technical:** `meter("openrouter")` (existing, `rates.json` unchanged); `note(tokens_in=usage.prompt_tokens, tokens_out=usage.completion_tokens, cost=usage.cost)` as `cloud.ask_openrouter` does; the call is made in `pocket_reader`, not through `ask_cloud`, so the `MEDICAL` guard in `cloud.py` is neither used nor weakened; the shared limit of 30 cloud calls a minute (`guard.too_many_calls`) applies.

### 8. What this change leaves alone
- **Status:** Agreed (user, 2026-12-07)
- **Plain English:** The browser's camera, frame ranking, vote, reasons and requests stay as they are, and so does the label-reading cleanup. The Roboflow and SAM 3 detectors stay as they are and Roboflow stays the default. Training a detector of our own (RF-DETR, PaliGemma 2, Florence-2) is a later change, if this one does not pass its gate. Moondream, Qwen3-VL, PaliGemma and Gemma 4 are not run inside the container: it has no GPU.
- **Pseudo-technical:** no change to `web/`, `countFrames`, `cleanup.js`, `to_strip_result`, `sam3_result`, `POCKET_CLASSES` or the default of `pocket_detector()`.

## High-level architecture flow
```text
user: "how many tablets are left?"
  -> assistant.count() -> camera frames -> clean() ranks them by sharpness (label cleanup, unchanged)
  -> countFrames (unchanged): frame 1, frame 2 [, 3, 4] -> POST /api/vision/fallback
  -> strips.find_pockets -> POCKET_DETECTORS["vlm"]
        problem? key_not_set                -> {error}
        too_many_calls?                     -> {error: rate_limited}
        strip_prep.prepare(frame)           -> blurry: no count, no model asked
                                               else colour crop, even brightness, light sharpen, size <= 1024
        pocket_reader.read_pockets(picture) -> OpenRouter chat completions, model 1 [, model 2] at temperature 0
              find_json + check_answer: bad_answer | foil | strips | inconsistent | unclear -> no count, no pockets
              valid                                                                         -> {count, full[], empty[], strips: 1}
  -> flow=strip log line (detector vlm, model, side, rows, cols, cropped, sharpness, pills, empty, unclear, why)
  -> browser vote: two frames agree -> "I can see N tablets"; else the existing reason and one request
```

## Low-level component design
| Component | Responsibility | Interaction |
|---|---|---|
| `backend/app/strip_prep.py` `prepare` | the colour preparation of decision 6; returns the picture, its sharpness and whether it was cropped | OpenCV (already in the image through `inference-sdk`), `run_in_threadpool` |
| `backend/app/pocket_reader.py` `PROMPT` | the fixed instruction and the JSON form | sent with every call |
| `pocket_reader.ask_model` | one chat-completions call at temperature 0; returns the reply text and usage | shared `cloud.OPENROUTER` client, `metrics.note` |
| `pocket_reader.find_json`, `check_answer`, `to_result` | find the object in the reply; the checks of decision 4; the common detector result plus `reading` (numbers and reason) for the log | pure functions |
| `pocket_reader.read_pockets` | the adapter: prepare, ask each model in order, check, map; 429 -> `rate_limited`, other failures -> `unavailable` | `Engine.run` |
| `backend/app/strips.py` `POCKET_DETECTORS`, `vision_fallback` | registers `vlm`; meters it as `openrouter`; takes `reading` out of the reply and adds it to the `flow=strip` line | `find_pockets`, `flow()` |
| `.env.example` | documents `POCKET_DETECTOR=vlm`, `POCKET_VLM_MODELS`, `STRIP_MIN_SHARPNESS` | none |

## Data contracts
```text
POST /api/vision/fallback {imageJpeg}            (unchanged request)
  -> counted: {strip: null, full: [{row, col}], empty: [{row, col}], count: int, strips: 1}
  -> refused: {strip: null, full: [], empty: [], strips: int}
  -> error:   {error: "key_not_set" | "rate_limited" | "unavailable"}
  rows and columns are counted from 1, top left, as the photo shows them.

reading (server only, taken out of the reply before it is sent):
  {side: "clear" | "foil" | "none" | null, strips: int | null, rows: int | null, cols: int | null,
   pills: int, empty: int, unclear: int, cropped: bool, sharpness: float,
   why: null | "blurry" | "unclear" | "foil" | "strips" | "inconsistent" | "bad_answer"}

flow=strip line (existing fields, plus):
  detector: "vlm", model: "<the model that answered>", side, rows, cols, cropped, sharpness, pills, empty, unclear, why
  never: image data, key, or any text written by the model
```

## Tool schemas
No tool call is used (decision 3). The JSON object the model is asked for:
```json
{
  "type": "object",
  "required": ["side", "strips", "rows", "cols", "pockets"],
  "properties": {
    "side":   {"type": "string", "enum": ["clear", "foil", "none"], "description": "clear: tablets can be seen through the plastic; foil: only the foil back is seen; none: no strip"},
    "strips": {"type": "integer", "minimum": 0, "description": "how many separate strips are in the photo"},
    "rows":   {"type": "integer", "minimum": 0, "maximum": 12},
    "cols":   {"type": "integer", "minimum": 0, "maximum": 12},
    "pockets": {
      "type": "array",
      "maxItems": 144,
      "items": {
        "type": "object",
        "required": ["row", "col", "status"],
        "properties": {
          "row":    {"type": "integer", "minimum": 1},
          "col":    {"type": "integer", "minimum": 1},
          "status": {"type": "string", "enum": ["pill", "empty", "unclear"]}
        }
      }
    }
  }
}
```
The fixed instruction (`PROMPT`), in short: "You count tablets in a medicine blister strip for a blind person. Answer with one JSON object and nothing else, in the form given. Report every tablet pocket once, by row and column from the top left. A pocket is `pill` when a tablet or capsule is inside it, `empty` when it is torn, pushed in or clearly has nothing inside. Small blank bumps that never held a tablet are not pockets. If you are not sure about a pocket, mark it `unclear`; never guess. If only the foil back can be seen, report side `foil`." The instruction is written to the model in English whatever the app's language; the person hears the browser's wording.

## Agent flow
None. This is a single model call inside a pocket detector; the conversational agent (`conversational-agent`) is not involved and does not see the photo.

## Open decisions
1. **Key banner.** `web/js/core/keybanner.js` names `roboflow` as the key for tablet counting. With `vlm` chosen it should name the OpenRouter key. Proposed: edit `missing-key-banner` in place (G3) so the key reported follows the detector in use. Agree, or leave the banner as it is for now.
2. **The model list.** Start with the two in decision 2, or name others (the free list changes quickly; check it before the gate).
3. **Gate thresholds** (decision 5): zero wrong numbers and a count on at least 80% of clear-side photos. Agree, or set other numbers.
4. **The user's counts** for the six photos in Context, and the real count of the Evion strip, are needed before the gate.
5. **Free-tier limits.** The free tier is about 25 counts a day (2 calls each). Buy $10 of OpenRouter credits once to lift it to 1,000 requests a day, or accept the cap while testing.
6. **Provider logging.** Whether the free providers keep or train on the photos they receive is not checked; the photo-only choice (decision 7) was made without it. Read each model's provider terms before the gate.
7. **A distinct reason for a blurry frame.** A frame skipped for blur currently reaches the browser as "nothing found" ("show the side where the tablets show through clear plastic"), which is the wrong advice. A distinct "hold still" answer would modify `pill-count-flow: Reason for no count`, which is not archived, so it would be an edit to that change (G3). Not proposed here; decide whether to do it.

## Risks
- **A confident wrong count.** Mitigated by the `unclear` pocket, the grid check, the two-frame vote and the gate; not removed. Free models are weaker than the model that read the photos in the chat, so the gate may fail them all. A wrong number found in the gate or in use stops the rollout.
- **Free-tier caps and churn.** 20 requests a minute and 50 a day (1,000 after $10 of credits), failed attempts count, and free models rotate out with little notice. Counting uses 2 to 4 calls, so a busy day can end in `rate_limited`, and the app then says it cannot count. `POCKET_VLM_MODELS` is a setting so a retired model is replaced without code.
- **Time.** Free models queue, and a call may take several seconds; up to four frames are asked when frames disagree. The browser waits 15 s per call; a second model is tried only inside that time. Measured in the gate; if too slow, the browser timeout is a separate change.
- **Privacy.** Strip photos leave the device for a free provider when `vlm` is chosen (decision 7), and the provider's retention is not checked (Open decision 6).
- **Sharpness floor.** A frame can be too blurry for a model yet above 12; a low floor was chosen because a plain strip scores low yet reads well. The unclear pocket and the vote cover the rest, and the gate measures it.
- **Strip outline.** A wrong crop can cut off pockets. The whole frame is used when no outline is found, and the gate runs with and without the crop.
- **Same strip, same mistake.** Two frames of one strip can share one misreading, so the vote does not catch everything. Only the gate measures this.
