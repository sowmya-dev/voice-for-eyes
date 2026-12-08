# Design: vision-model-pill-count

## Context
The problem: the app cannot count the clear-pocket strip of 10 with 4 green capsules left. See [`proposal.md`](proposal.md) and the gate result in [`pill-count-flow/design.md`](../pill-count-flow/design.md): the trained Roboflow model finds no pocket on it at any confidence, and SAM 3 finds the 4 pills at 0.54-0.55, the same range as used pockets. The user then retrained the model with `pill_present` and `no` data and reports it still does not work (2026-12-07, not reproduced here: the retrained model's id and a log line were not seen). The agreed reading (user, 2026-12-07) is that the model has not learned pill pockets, so no threshold fixes it; only much more labelled data or a different model will.

**What was checked on 2026-12-07, and what was not:**
- Seven phone photos sent by the user (WhatsApp copies, 720×1280) and two stock photos were read **by eye by a vision-language model (Claude Opus 5.5) in a chat**, not through this app and not through OpenRouter. It named each strip's layout and decided each pocket. Its counts: green softgels 2×5: 4 (the strip above); oval strip with 2 dummy slots: 2; the same kind of strip, full: 4; red 6×5: 29 (bottom-right pocket broken); blue 2×5: 6; orange 2×5: 8; Evion, foil side: no count (the pills cannot be seen). **The user has not yet confirmed these counts.** That reading was by a stronger model than the free ones, so it said little about them; the measurements below are the evidence that matters.
- **Measured on 2026-12-07 through code, on 8 of the user's phone photos** (hand counts by the assistant: 5, 2, 29, 4, 4, 6, 8, 3 pills; the red 6x5 strip's 29 is still to be confirmed by the user), at temperature 0, with this design's own instruction and checks, photo sent at most 1024 px wide:
  - **Gemini 3 Flash** (`google/gemini-3-flash-preview`, paid): full photos 14/16 exact over two runs, 2 wrong (the red 6x5 strip read 28 for 29, both runs: the bottom-left pocket was called empty when it looks full); the same photos cropped by hand to the strip 13/16 exact, **0 wrong**, 3 safe refusals (the blue strip as `foil` twice, one capsule strip `unclear` once). 1,287 tokens in and 238 out on average, **$0.00135 a call**, 2.4 to 4.3 s a call. A first prompt that asked for counts only (not this grid) gave 16/16 on both full and cropped photos.
  - **Free models**, one run on the full photos: `nvidia/nemotron-3.5-super-vl:free` 2/8 exact, 2 wrong, 3 not valid JSON, 1 grid that did not add up, 14 s median (past the 13 s deadline); `google/gemma-4-31b-it:free` 1/8, the other 7 refused with 429. Cheaper paid models (Claude Haiku 5.5, Gemini 3.1 Flash Lite) sometimes gave wrong numbers (Haiku 9 for 4; Flash Lite 8 for 6) in an earlier prompt.
  - The OpenRouter account now holds $10 of credit (user, 2026-12-07), so it is no longer on the free tier's 50-requests-a-day cap.
  - Google Cloud Vision's built-in object detection and labels (stable and latest) found no pill, strip or pocket on any of the 8 photos, so it is not a counter; it stays the label text reader.
- Sharpness of the same photos (variance of the Laplacian on the centre, at 720 px wide): 11, 15, 32, 59, 75, 132 and 359. The plain blue strip scored 15 yet was easy to count, so a sharpness bar alone would refuse good photos; it is therefore set low (12) and is only a floor. The `unclear` pocket and the frame vote do the rest.
- The two stock photos carry a watermark and are not used for any measurement.
- The server runs on CPU only (user, 2026-12-07), so no model runs inside the container. The OpenRouter free tier, as reported by third-party pages read on 2026-12-07, allows 20 requests a minute and 50 a day until $10 of credits have ever been bought, then 1,000 a day; failed attempts count; free models rotate out without notice. These figures come from OpenRouter's limits page and write-ups of it, not from a call made for this change.
- OpenCV is already in the backend image: `inference-sdk` depends on `opencv-python` and the `Dockerfile` installs its system libraries.
- **Not checked:** whether the providers keep the prompts they receive (the paid Flash route and the free ones), any photo taken through the app's camera, and anything beyond these 8 photos (the gate, decision 5, does that).

## Design decisions

### 1. A vision-language model reads the strip pocket by pocket
- **Status:** Agreed (user, 2026-12-07: "update the specs and then start dev")
- **Plain English:** Roboflow's model only knows the strips it was trained on, and SAM 3 cannot tell a used pocket from a full one by its score. A general vision-language model can look at the whole strip, see its layout (a 2×5 strip, a 6×5 strip, an oval strip with two dummy slots), and decide each pocket in turn, as a person would. That is what read the user's photos correctly in a chat. It becomes one more pocket detector, chosen in settings, so nothing else in the app changes.
- **Pseudo-technical:** `POCKET_DETECTORS["vlm"] = Engine(vlm_problem, pocket_reader.read_pockets)`; `pick("POCKET_DETECTOR", ...)` keeps `roboflow` as the default; `vlm_problem = "key_not_set" if not OPENROUTER_API_KEY else None` (OpenRouter is not in `health.SERVICES`, so there is no `down`).

### 2. OpenRouter models, paid Gemini 3 Flash first, free models after
- **Status:** Agreed (user, 2026-12-07: "update the specs and then start dev", after the recommendation to put the paid model first and read the free ones as fallback)
- **Plain English:** The server has no GPU, so the model runs elsewhere. The app already has an OpenRouter key and a client for it, and the user agreed that the photo may go to the model (decision 7). The measurements in Context show the free models cannot be relied on (Nemotron 2/8 with wrong numbers and 14 s, Gemma 31B refused 7 of 8), while Gemini 3 Flash costs about $0.0014 a call and answered in 2.4 to 4.3 s. So Flash is asked first and the two free models follow only when it fails (error, rate limit, or an answer that is not JSON). A model that reads the strip and says it is unsure is final, so a second model is never used to overrule a refusal. `openrouter/free` stays out: it routes to whichever free model is available, which may not see images. The model id ends in `-preview`, so Google may change it; it is a setting, not code.
- **Pseudo-technical:** `POCKET_VLM_MODELS = env list, default ["google/gemini-3-flash-preview", "google/gemma-4-31b-it:free", "nvidia/nemotron-3.5-super-vl:free"]`; `for model in models: code, text = await ask(model, image); if code == 200 and find_json(text): return it; if code == 429: limited = True; else continue`; `POST https://openrouter.ai/api/v1/chat/completions` through the shared `cloud.OPENROUTER` `RestService` (one shared client, `shared-clients-and-timeouts`); timeout 12 s per model, the browser waits 15 s, so a second model is tried only while time remains: `deadline = start + 13`. `max_tokens` 1024 (a 30-pocket grid is about 450 tokens).

### 3. One JSON answer form, checked by the server
- **Status:** Agreed (user, 2026-12-07: "update the specs and then start dev")
- **Plain English:** Free text could hold a number in any form, or none. The model is told to answer with one JSON object: the side shown, how many strips, and one string of letters per row (P tablet, E empty, U unclear; decision 12). Free models do not all support a forced tool call, so the form is asked for in the instruction and checked by the server; an answer that is not valid is `bad_answer` and gives no count. The instruction tells the model not to count dummy slots (the small blank bumps on oval strips) and to mark a pocket `unclear` rather than guess. Temperature 0 keeps the answer as steady as the model allows.
- **Pseudo-technical:** `body = {model, temperature: 0, max_tokens: 1024, messages: [{role: "system", content: PROMPT}, {role: "user", content: [{type: "text", text: "Read this strip."}, {type: "image_url", image_url: {url: "data:image/jpeg;base64," + prepared}}]}]}`; `find_json(text)`: the first balanced `{...}` in the reply (a code block or a lead-in sentence is allowed); validated against the schema below with `json` only, no extra library.

### 4. Never a guessed number, and the browser's existing reasons
- **Status:** Agreed (user, 2026-12-07: "update the specs and then start dev")
- **Plain English:** A model can be wrong while sounding sure. Three checks stand between its answer and a spoken number. First, any pocket it is unsure of, the foil side, no strip or two strips, or a pocket list that does not add up to rows times columns gives no count at all. Second, the browser's frame vote (`pill-count-flow`) still needs two frames to agree. Third, the one request per strip and the honest final answer stay as they are. A refused reading returns no pockets, so the browser gives the reasons it already has: "show the side where the tablets show through clear plastic, hold it still in good light" for the foil side and for unsure pockets, and "show one strip" for two strips.
- **Pseudo-technical:** `check_answer(a) -> reason | None`: `bad_answer` (no JSON, or schema fails) | `foil` (side != "clear") | `strips` (strips != 1) | `inconsistent` (len(pockets) != rows*cols or a (row, col) repeats or is out of range) | `unclear` (any status == "unclear"). `to_result(a)`: reason -> `{strip: None, full: [], empty: [], strips: a.strips or 0}`; else `{strip: None, full: [{row, col}...], empty: [{row, col}...], count: n_pill, strips: 1}`. The browser's `sawPockets` is false for a refused reading, so `why` becomes `nothing_found` (or the `strips` request), as today.

### 5. Accuracy gate before it is recommended
- **Status:** Agreed (user, 2026-12-07: "update the specs and then start dev")
- **Plain English:** One reading in a chat is not proof, and the chat reader was a stronger model than the free ones. Before `vlm` is recommended in `.env.example`, each candidate model (Gemini 3 Flash first, then the free ones) is run through the app's own endpoint on the user's photos with known counts: the six counted photos above, then at least 30 more of the user's own (original phone photos, not WhatsApp copies), both sides, full, half-used and nearly empty strips. Each candidate is run with the colour preparation (decision 6) and without it, so the preparation proves its worth. A candidate passes only if it never gives a wrong number and gives a count on at least 4 of 5 clear-side photos. Any wrong number stops that candidate, and the photo is studied before anything else. The 8-photo pre-run in Context did not meet the bar on Flash alone (one wrong number on the red strip with the full photo), so the gate is still to be passed. If no model passes, this change does not ship `vlm` as recommended, and the next step is a detector of our own (more labelled data), a separate change. This is a gate, not a task.
- **Pseudo-technical:** `gate: POCKET_DETECTOR=vlm POCKET_VLM_MODELS=<one model> STRIP_MIN_SHARPNESS=0 docker compose up -d --build; for each photo: POST /api/vision/fallback twice; record count (or none) and the flow=strip line; repeat with preparation off (a gate-only switch) ; pass = wrong == 0 and counted_clear / clear >= 0.8; the account holds $10 of credit, so the free tier's 50-a-day cap no longer applies to paid models; free models still do.`

### 6. Colour strip preparation, on the server, separate from label cleanup
- **Status:** Agreed (user, 2026-12-07: "update the specs and then start dev")
- **Plain English:** The label-reading cleanup (`web/js/io/cleanup.js`) turns frames grey, doubles their size and makes a black-and-white copy, which is right for text and wrong for counting, where pill colour is the strongest clue. So counting gets its own preparation, in colour, on the server, and the label cleanup is not touched. The server gets one frame per request, so it cannot average frames; the browser's two-frame vote does that job. The steps: skip a frame that is too blurry to read (the floor is low, 12, because a plain strip scores low yet reads well); find the strip's outline and crop and straighten it so the pills fill the picture (this matters most for a small model); even out brightness on the lightness channel only so colours stay true; sharpen lightly; shrink to at most 1024 pixels on the long side, never enlarge. If no outline is found, the whole frame is used.
- **Pseudo-technical:** `strip_prep.prepare(jpeg_bytes) -> {jpeg: bytes, sharpness: float, cropped: bool}`; `img = cv2.imdecode(...)`; `sharpness = laplacian_var(gray(centre half))` at a copy 720 px wide; `if sharpness < STRIP_MIN_SHARPNESS: return blurry`; outline: largest contour of an edge map or saturation mask whose area >= 20% of the frame, `cv2.approxPolyDP` -> 4 points -> `cv2.getPerspectiveTransform` + `warpPerspective`, else its bounding rectangle, else whole frame; `lab = cvtColor(BGR2LAB); L = CLAHE(clip=2.0, tile=8x8).apply(L)`; sharpen: `addWeighted(img, 1.3, GaussianBlur(img, sigma=2), -0.3, 0)` (weights Proposed, tested with and without in the gate); `scale = min(1, 1024 / max(h, w))`; `imencode(".jpg", quality 90)`. Runs in `run_in_threadpool`, as the other model calls do. Evidence from the pre-run (hand-cropped photos, not this code): with the grid prompt the crop removed Flash's wrong count on the red strip, and made it refuse the blue strip as `foil`; so the preparation can raise safety and lower coverage, and the gate runs with and without it.

### 7. Privacy and cost
- **Status:** Agreed (user, 2026-12-07: "Yes, photo only")
- **Plain English:** With `vlm` chosen, strip photos go to a free model on OpenRouter, as label photos already go to Google and strip photos to Roboflow. Only the prepared photo goes, with a fixed instruction and no question, label text or history, and it goes through its own call, not `/api/cloud`, which keeps its medicine guard. It is off unless chosen. Whether a free provider keeps the prompts it receives is **not checked**, and is listed in Open decisions. Each call is metered like every other service. Free models report no cost; the use shows in the log report as calls and tokens.
- **Pseudo-technical:** `meter("openrouter")` (existing, `rates.json` unchanged); `note(tokens_in=usage.prompt_tokens, tokens_out=usage.completion_tokens, cost=usage.cost)` as `cloud.ask_openrouter` does; the call is made in `pocket_reader`, not through `ask_cloud`, so the `MEDICAL` guard in `cloud.py` is neither used nor weakened; the shared limit of 30 cloud calls a minute (`guard.too_many_calls`) applies.

### 8. What this change leaves alone
- **Status:** Agreed (user, 2026-12-07)
- **Plain English:** The browser's camera, frame ranking, vote, reasons and requests stay as they are, and so does the label-reading cleanup. The Roboflow and SAM 3 detectors stay as they are and Roboflow stays the default. Training a detector of our own (RF-DETR, PaliGemma 2, Florence-2) is a later change, if this one does not pass its gate. Moondream, Qwen3-VL, PaliGemma and Gemma 4 are not run inside the container: it has no GPU.
- **Pseudo-technical:** no change to `web/`, `countFrames`, `cleanup.js`, `to_strip_result`, `sam3_result`, `POCKET_CLASSES` or the default of `pocket_detector()`.

### 9. Count at once; read the label only for the pack size
- **Status:** Agreed (user, 2026-12-07: when the user asks for the pill count, do not try to find the name or expiry, just count)
- **Plain English:** Today a question about the count first reads the whole label (about 10 s on a laptop) and only then counts, by which time the hand may have moved, and the answer is built around a label nobody asked about. Now the assistant looks, counts, and says the number. A detector that sees only used pockets (the old Roboflow model) still needs the printed pack size: for that case alone the label is read once, silently, and the person is asked to show the printed side only if the size is still unknown. A label remembered from earlier in the session is still used, so an expired-medicine warning still comes first. No photo is stored and the person is not asked to confirm the count here (user, 2026-12-07).
- **Pseudo-technical:** `assistant.count()`: keep the `known` branch; replace `const { reading: label } = await capture()` by `const label = remembered()?.reading ?? emptyReading()`; `result = await countOnce(); counted = countFrom(result, labelNow(label))`; if `!counted && result?.empty != null && !labelNow(label).packCount`: `await capture()` (silent, no prompt), `counted = countFrom(result, labelNow(label))`; only if still not counted run the existing one request (`needTotal` shows `count.need_total` and reads again). `labelNow(label)` is never null, so `deliver`, `tilesFor` and `evaluate` see an empty reading, not `undefined`.

### 10. The key banner names the detector's key
- **Status:** Agreed (user, 2026-12-07)
- **Plain English:** The banner says "Key not set to perform tablet counting" and today always means the Roboflow key. With `vlm` chosen the key that counting needs is OpenRouter's, so the status says which key counting needs and the banner follows it. `missing-key-banner`, not yet archived, is edited in place (G3).
- **Pseudo-technical:** `/api/status` adds `countKey: "openrouter" if pocket_detector() == "vlm" else "roboflow"` (`sam3` uses the Roboflow key); the browser keeps `KEY_OF.tablet_counting` as the default `'roboflow'` and overrides it from `status.countKey`.

### 11. The empty pockets are told too
- **Status:** Agreed (user, 2026-12-07: after testing, the number of empty pockets is needed as well as the tablets)
- **Plain English:** The model already marks each pocket as tablet or empty, but only the tablets were said. Now the answer adds the empty ones: "I can see 4 tablets. 3 pockets are empty." A full strip says none are empty. Frames still have to agree on the empty number as they do on the count; if they do not, only the count is said. No tile is added to the screen in this change (the spoken answer is what was asked for).
- **Pseudo-technical:** `to_result()` sets `emptyKnown: true` on a counted reading. `countFrames` votes `f.empty.length` including 0 when `f.emptyKnown` (otherwise 0 still means not reported, as before). `countFrom(result)`: with `result.count != null` and `result.empty != null`, append `count.empty` / `count.empty_one` / `count.empty_none` to the segments. New strings in all four languages in `templates.js`. The remembered `countSegments` carry the sentence, so asking again says it again.

### 12. A short answer form, and frames asked together
- **Status:** Agreed (user, 2026-12-07: the 30-pocket strip was slow to count)
- **Plain English:** Measured on the user's photos: one Flash call on the 30-pocket strip took about 4 s and wrote 570 tokens, because each pocket was a small object (`{"row": 3, "col": 2, "status": "pill"}`). Asking for one string of letters per row (`"PPPEU"`) gives 40 tokens for the same strip. On 20 calls across four photos, including four full-photo and four cropped runs of the 30-pocket strip, every count was exact (the old form read that strip as 28 on the full photo) and a call took about 2 to 3 s; a few calls took 9 to 12 s, which is provider delay, not the answer length. The browser also asked its frames one after another, so two frames cost two calls in a row and a disagreement on a big strip cost up to four. Now the two sharpest frames go together, and the next two together only if they disagree. The safety checks are unchanged: any `U`, rows of different length, the foil side, two strips or a letter outside P, E, U gives no count.
- **Pseudo-technical:** `PROMPT` asks for `{"side", "strips", "grid": ["PPEU", ...]}`. `from_grid(a)` turns it into the existing `{side, strips, rows, cols, pockets}` (rows = number of strings, cols = the longest, one pocket per letter; a letter outside P/E/U becomes an invalid status, so `check_answer` returns `bad_answer`; a short row leaves rows times columns unmet, so `inconsistent`). An answer already in the old pocket-list form is still read. `check_answer`, `to_result` and `numbers` are unchanged. `countFrames`: `Promise.all` over the first two frames, vote, and if not decided `Promise.all` over the next two. Not done: speculative extra frames, a second model in parallel, and trimming the prompt or the 1024 px size.

### 13. The crop is off unless asked for
- **Status:** Agreed (user, 2026-12-07: the 30-pocket strip was slow to count; the cause is below). Settles the crop half of decision 6 until the gate runs.
- **Plain English:** In the app, the 30-pocket photo was cropped to the patterned cushion in the corner, not to the red strip, so the model saw fabric and answered `foil`: no count, and the person was asked to move the strip. That is the slowness. The outline is the biggest edge shape in the frame, which a busy background beats. Measured on the eight photos, no simple size or shape rule tells a good outline from a bad one. The model reads the whole photo correctly (4 of 4 runs of this strip with the short reply form, and 20 of 20 on the photos tried), so the crop is off by default and `STRIP_CROP=on` turns it on, which also gives the gate its with-and-without comparison. Sharpness check, lightness evening, light sharpening and sizing stay on.
- **Pseudo-technical:** `strip_prep.crop_enabled()` reads `STRIP_CROP` (`on` / `1` / `true`); `prepare()` calls `crop_strip` only then; `reading.cropped` stays in the log.

### 14. An approximate count when one or two pockets are unclear
- **Status:** Agreed (user, 2026-12-08: "1,2,3 GO" to the proposal that one unsure pocket among clear ones should not cancel the whole answer)
- **Plain English:** On a 30-pocket strip, glare on one pocket made the model mark it unsure and the whole count was refused, so the person was asked to show the strip again and again. Now, when only one or two pockets are unsure and the rest are clear, the app says "at least 29 tablets, one pocket was unclear", once, and does not ask again. It is never a plain number, it is not remembered as the strip's count, and with three or more unsure pockets the old refusal stands. Frames that were unsure used to be treated like frames that saw nothing, so no more frames were asked; now they are asked.
- **Pseudo-technical:** `to_result()`: reason `unclear` with `pills >= 1` and `unsure <= APPROX_MAX_UNSURE` (2) adds `approx: {pills, empty, unsure}` and still no `count`, `full` or `empty`. `countFrames` votes `approx` as `pills,empty,unsure`, needing two frames and no equal rival; `sawPockets` also counts a frame with `approx`. `assistant.count()` skips the "show the strip" request when `result.approx` is set and says `count.approx` / `count.approx_one`. `check_answer` is unchanged.

### 15. The request names the problem
- **Status:** Agreed (user, 2026-12-08)
- **Plain English:** The reason a reading is refused was only in the log, so the person heard "show the whole strip" whatever went wrong. Now the reason travels with the result and the app says what helps: glare gets "tilt it away from shine", blurry gets "hold still and use more light". With no reason given the old request is chosen as before.
- **Pseudo-technical:** every refused result carries `problem` (`unclear`, `blurry`, `foil`, `strips`, `inconsistent`, `bad_answer`); `countFrames` returns the most common one; `COUNT_REQUEST_FOR` gains `unclear` and `blurry`; `count()` uses `COUNT_REQUEST_FOR[result.problem] ?? COUNT_REQUEST_FOR[result.why] ?? default`.

## High-level architecture flow
```text
user: "how many tablets are left?"
  -> assistant.count(): no label read first (decision 9) -> camera frames -> clean() ranks them by sharpness (label cleanup, unchanged)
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
| `web/js/core/assistant.js` `count()` | decision 9: count first, read the label once only for a missing pack size | `countOnce`, `capture`, `labelNow`, `emptyReading` |
| `backend/app/main.py` `status`, `web/js/core/keybanner.js` | decision 10: `countKey` and the banner's key for counting | `/api/status`, `ports.using` |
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
  "required": ["side", "strips", "grid"],
  "properties": {
    "side":   {"type": "string", "enum": ["clear", "foil", "none"], "description": "clear: tablets can be seen through the plastic; foil: only the foil back is seen; none: no strip"},
    "strips": {"type": "integer", "minimum": 0, "description": "how many separate strips are in the photo"},
    "grid":   {"type": "array", "maxItems": 12, "items": {"type": "string", "pattern": "^[PEU]{1,12}$"}, "description": "one string per row from the top, one letter per pocket from the left: P tablet, E empty, U not sure"}
  }
}
```
The fixed instruction (`PROMPT`), in short: "You count tablets in a medicine blister strip for a blind person. Answer with one JSON object and nothing else, in the form given. `grid` has one string per row of tablet pockets from the top, and one letter per pocket from the left: `P` when a tablet or capsule is inside it, `E` when it is torn, pushed in or clearly has nothing inside, `U` when you are not sure (never guess). Every row has the same number of letters. Small blank bumps that never held a tablet are not pockets. If only the foil back can be seen, report side `foil`." The instruction is written to the model in English whatever the app's language; the person hears the browser's wording.

## Agent flow
None. This is a single model call inside a pocket detector; the conversational agent (`conversational-agent`) is not involved and does not see the photo.

## Open decisions
Decided on 2026-12-07: the key banner follows the detector (decision 10); the model list starts with paid Gemini 3 Flash (decision 2); the OpenRouter credit is bought; a distinct "hold still" reason for a blurry frame is left as it is (a frame skipped for blur reaches the browser as "nothing found"; changing it would edit `pill-count-flow: Reason for no count`, G3).
1. **Gate thresholds** (decision 5): zero wrong numbers and a count on at least 80% of clear-side photos. Agreed with the gate itself; the pre-run did not meet it on Flash alone, so it is still to be passed.
2. **The user's counts** for the six photos in Context, the red 6x5 strip's 29 above all (Flash read 28), and the real count of the Evion strip, are needed before the gate.
3. **Provider logging.** Whether the paid Flash route and the free providers keep or train on the photos they receive is not checked. Read the provider terms before the gate (user, 2026-12-07).

## Risks
- **A confident wrong count.** Measured: Flash read 28 for 29 on the red 6x5 strip, both runs, with the full photo. Two frames of one strip share the same mistake, so the vote does not catch it. Mitigated by the `unclear` pocket, the grid check, the two-frame vote and the gate; not removed. Free models are weaker than the model that read the photos in the chat, so the gate may fail them all. A wrong number found in the gate or in use stops the rollout.
- **Free-tier caps and churn.** The free models are only a fallback: they refuse with 429 and rotate out with little notice. Paid Flash costs about $0.0027 a count (two frames) and, with $10 of credit, is not capped at 50 a day; when the credit runs out the app says it cannot count. `POCKET_VLM_MODELS` is a setting so a retired model is replaced without code.
- **Time.** Free models queue, and a call may take several seconds; up to four frames are asked when frames disagree. The browser waits 15 s per call; a second model is tried only inside that time. Measured in the gate; if too slow, the browser timeout is a separate change.
- **Privacy.** Strip photos leave the device for a free provider when `vlm` is chosen (decision 7), and the provider's retention is not checked (Open decision 6).
- **Sharpness floor.** A frame can be too blurry for a model yet above 12; a low floor was chosen because a plain strip scores low yet reads well. The unclear pocket and the vote cover the rest, and the gate measures it.
- **Strip outline.** A wrong crop can cut off pockets. The whole frame is used when no outline is found, and the gate runs with and without the crop.
- **Same strip, same mistake.** Two frames of one strip can share one misreading, so the vote does not catch everything. Only the gate measures this.
