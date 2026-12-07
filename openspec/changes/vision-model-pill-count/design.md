# Design: vision-model-pill-count

## Context
The problem: the app cannot count the clear-pocket strip of 10 with 4 green capsules left. See [`proposal.md`](proposal.md) and the gate result in [`pill-count-flow/design.md`](../pill-count-flow/design.md): the trained Roboflow model finds no pocket on it at any confidence, and SAM 3 finds the 4 pills at 0.54-0.55, the same range as used pockets.

**What was checked on 2026-12-07, and what was not:**
- Seven phone photos sent by the user (WhatsApp copies, 720×1280) and two stock photos were read **by eye by a vision-language model (Claude Opus 5.5) in a chat**, not through this app and not through any API. It named each strip's layout and decided each pocket. Its counts: green softgels 2×5: 4 (the strip above); oval strip with 2 dummy slots: 2; the same kind of strip, full: 4; red 6×5: 29 (bottom-right pocket broken); blue 2×5: 6; orange 2×5: 8; Evion, foil side: no count (the pills cannot be seen). **The user has not yet confirmed these counts**, and no photo has been read by the model through code. This is the evidence for decision 1, and it is why decision 5 is a gate.
- Sharpness of the same photos (variance of the Laplacian on the centre, at 720 px wide): 11, 15, 32, 59, 75, 132 and 359. The plain blue strip scored 15 yet was easy to count, so a sharpness bar alone would refuse good photos. The frame vote and the `unclear` pocket do that job here instead.
- The two stock photos carry a watermark and are not used for any measurement.
- **Not checked:** the model through its API, the time a call takes, its cost on real photos, and any photo taken through the app's camera.

## Design decisions

### 1. A vision-language model reads the strip pocket by pocket
- **Status:** Proposed
- **Plain English:** Roboflow's model only knows the strips it was trained on, and SAM 3 cannot tell a used pocket from a full one by its score. A general vision-language model can look at the whole strip, see its layout (a 2×5 strip, a 6×5 strip, an oval strip with two dummy slots), and decide each pocket in turn, as a person would. That is what read the user's photos correctly. It becomes one more pocket detector, chosen in settings, so nothing else in the app changes.
- **Pseudo-technical:** `POCKET_DETECTORS["vlm"] = Engine(vlm_problem, pocket_reader.read_pockets)`; `pick("POCKET_DETECTOR", ...)` keeps `roboflow` as the default; `vlm_problem = "key_not_set" if not ANTHROPIC_API_KEY else "down" if health.is_down("anthropic") else None`.

### 2. Which model, and through which service
- **Status:** Proposed
- **Plain English:** The model that read the photos was Claude Opus 5.5, and the app already keeps a place for `ANTHROPIC_API_KEY`. The gate (decision 5) runs first with that model. A cheaper model (Claude Sonnet 5.5 or Haiku 5.5) becomes the default only if it passes the same gate. Free OpenRouter models are not used for this: photos of a person's medicines should not go to a free service that may keep them, and `cloud.py` already keeps medicine topics away from them.
- **Pseudo-technical:** `POCKET_VLM_MODEL = env("POCKET_VLM_MODEL", "claude-opus-5-5")`; `POST https://api.anthropic.com/v1/messages` with headers `x-api-key`, `anthropic-version: 2023-06-01`, through a `RestService` in `clients.py` (one shared client, `shared-clients-and-timeouts`); timeout 12 s (the browser waits 15 s for `/api/vision/fallback`).

### 3. One forced tool call, one answer form
- **Status:** Proposed
- **Plain English:** Free text could hold a number in any form, or none. So the model is given one tool, `report_pockets`, and must answer through it: the side shown, how many strips, the rows and columns, and every pocket as pill, empty or unclear. Temperature 0 keeps the answer as steady as the model allows. The prompt tells it not to count dummy slots (the small blank bumps on oval strips) and to mark a pocket `unclear` rather than guess.
- **Pseudo-technical:** `body = {model, max_tokens: 1024, temperature: 0, system: PROMPT, tools: [REPORT_POCKETS], tool_choice: {type: "tool", name: "report_pockets"}, messages: [{role: "user", content: [{type: "image", source: {type: "base64", media_type: "image/jpeg", data: imageJpeg}}, {type: "text", text: "Read this strip."}]}]}`; answer = the first `tool_use` block's `input`.

### 4. Never a guessed number, and the browser's existing reasons
- **Status:** Proposed
- **Plain English:** A model can be wrong while sounding sure. Three checks stand between its answer and a spoken number. First, any pocket it is unsure of, the foil side, no strip or two strips, or a pocket list that does not add up to rows times columns gives no count at all. Second, the browser's frame vote (`pill-count-flow`) still needs two frames to agree. Third, the one request per strip and the honest final answer stay as they are. A refused reading returns no pockets, so the browser gives the reasons it already has: "show the side where the tablets show through clear plastic, hold it still in good light" for the foil side and for unsure pockets, and "show one strip" for two strips.
- **Pseudo-technical:** `check_answer(a) -> reason | None`: `bad_answer` (no tool_use, or schema fails) | `foil` (side != "clear") | `strips` (strips != 1) | `inconsistent` (len(pockets) != rows*cols or a (row, col) repeats or is out of range) | `unclear` (any status == "unclear"). `to_result(a)`: reason -> `{strip: None, full: [], empty: [], strips: a.strips or 0}`; else `{strip: None, full: [{row, col}...], empty: [{row, col}...], count: n_pill, strips: 1}`. The browser's `sawPockets` is false for a refused reading, so `why` becomes `nothing_found` (or the `strips` request), as today.

### 5. Accuracy gate before it is recommended
- **Status:** Proposed
- **Plain English:** One reading in a chat is not proof. Before `vlm` is recommended in `.env.example`, it is run through the app's own endpoint on the user's photos with known counts: the six counted photos above, then at least 30 more of the user's own (original phone photos, not WhatsApp copies), both sides, full, half-used and nearly empty strips. It passes only if it never gives a wrong number, and gives a count on at least 4 of 5 clear-side photos. Any wrong number stops it, and the photo is studied before anything else. This is a gate, not a task.
- **Pseudo-technical:** `gate: POCKET_DETECTOR=vlm docker compose up -d --build; for each photo: POST /api/vision/fallback twice; record count (or none) and the flow=strip line; pass = wrong == 0 and counted_clear / clear >= 0.8; repeat for each candidate model (decision 2); record the results in this Context.`

### 6. Privacy and cost
- **Status:** Proposed
- **Plain English:** With `vlm` chosen, strip photos go to Anthropic, as label photos already go to Google and strip photos to Roboflow. Only the photo goes, with no question, label text or history. It is off unless chosen. Each call is metered like every other service, so its cost shows in the log report.
- **Pseudo-technical:** `meter("anthropic-vision")`; `note(images=1, tokens_in=usage.input_tokens, tokens_out=usage.output_tokens)`; `rates.json["anthropic-vision"]` with the price per million tokens for the model in use, checked at build with its source (as every other entry).

### 7. What this change leaves alone
- **Status:** Agreed (user, 2026-12-07: "need this part of the branch", the image reading flow only)
- **Plain English:** The browser's camera, frame ranking, vote, reasons and requests stay as they are. The Roboflow and SAM 3 detectors stay as they are and Roboflow stays the default. Training or hosting a model of our own (PaliGemma 2, MediaPipe) is a later change, if this one does not pass its gate or costs too much.
- **Pseudo-technical:** no change to `web/`, `countFrames`, `to_strip_result`, `sam3_result`, `POCKET_CLASSES` or the default of `pocket_detector()`.

## High-level architecture flow
```text
user: "how many tablets are left?"
  -> assistant.count() -> camera frames -> clean() ranks them by sharpness
  -> countFrames (unchanged): frame 1, frame 2 [, 3, 4] -> POST /api/vision/fallback
  -> strips.find_pockets -> POCKET_DETECTORS["vlm"]
        problem? key_not_set | down        -> {error}
        too_many_calls?                    -> {error: rate_limited}
        pocket_reader.read_pockets(image)  -> Anthropic Messages API, tool report_pockets, temperature 0
              check_answer: bad_answer | foil | strips | inconsistent | unclear -> no count, no pockets
              valid                                                             -> {count, full[], empty[], strips: 1}
  -> flow=strip log line (detector vlm, model, side, rows, cols, pills, empty, unclear, why)
  -> browser vote: two frames agree -> "I can see N tablets"; else the existing reason and one request
```

## Low-level component design
| Component | Responsibility | Interaction |
|---|---|---|
| `backend/app/pocket_reader.py` `PROMPT`, `REPORT_POCKETS` | the fixed instruction and the tool schema | sent with every call |
| `pocket_reader.ask_model` | one Messages API call, forced tool, temperature 0; returns the tool input and usage | `clients.RestService`, `metrics.note` |
| `pocket_reader.check_answer` | the checks of decision 4; returns a reason or `None` | pure function |
| `pocket_reader.to_result` | the common detector result, plus `reading` (numbers and reason) for the log | pure function |
| `pocket_reader.read_pockets` | the adapter: ask, check, map; status 429 -> `rate_limited`, other errors -> `unavailable` | `Engine.run` |
| `backend/app/strips.py` `POCKET_DETECTORS`, `vision_fallback` | registers `vlm`; takes `reading` out of the reply and adds it to the `flow=strip` line | `find_pockets`, `flow()` |
| `backend/app/rates.json`, `.env.example` | the `anthropic-vision` rate; `POCKET_DETECTOR=vlm` and `POCKET_VLM_MODEL` documented | none |

## Data contracts
```text
POST /api/vision/fallback {imageJpeg}            (unchanged request)
  -> counted: {strip: null, full: [{row, col}], empty: [{row, col}], count: int, strips: 1}
  -> refused: {strip: null, full: [], empty: [], strips: int}
  -> error:   {error: "key_not_set" | "down" | "rate_limited" | "unavailable"}
  rows and columns are counted from 1, top left, as the photo shows them.

reading (server only, taken out of the reply before it is sent):
  {side: "clear" | "foil" | null, strips: int | null, rows: int | null, cols: int | null,
   pills: int, empty: int, unclear: int, why: null | "unclear" | "foil" | "strips" | "inconsistent" | "bad_answer"}

flow=strip line (existing fields, plus):
  detector: "vlm", model: "<POCKET_VLM_MODEL>", side, rows, cols, pills, empty, unclear, why
  never: image data, key, or any text written by the model
```

## Tool schemas
```json
{
  "name": "report_pockets",
  "description": "Report the medicine strip in the photo, pocket by pocket.",
  "input_schema": {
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
}
```
The fixed instruction (`PROMPT`), in short: "You count tablets in a medicine blister strip for a blind person. Report every tablet pocket once, by row and column from the top left. A pocket is `pill` when a tablet or capsule is inside it, `empty` when it is torn, pushed in or clearly has nothing inside. Small blank bumps that never held a tablet are not pockets. If you are not sure about a pocket, mark it `unclear`; never guess. If only the foil back can be seen, report side `foil`."

## Agent flow
None. This is a single tool-forced model call inside a pocket detector; the conversational agent (`conversational-agent`) is not involved and does not see the photo.

## Open decisions
1. **Key banner.** `web/js/core/keybanner.js` names `roboflow` as the key for tablet counting. With `vlm` chosen it should name the Anthropic key. Proposed: edit `missing-key-banner` in place (G3) so `/api/status` reports the key of the detector in use. Agree, or leave the banner as it is for now.
2. **Default model** after the gate: Opus 5.5 (read the photos), or Sonnet 5.5 / Haiku 5.5 if they pass the same gate at lower cost and time.
3. **Gate thresholds** (decision 5): zero wrong numbers and a count on at least 80% of clear-side photos. Agree, or set other numbers.
4. **The user's counts** for the six photos in Context, and the real count of the Evion strip, are needed before the gate.
5. **Fallback service.** Whether Gemini (free tier, Google AI Studio) should be a second `vlm` service behind the same tool form. Not proposed now: its free tier may use the photos for training (`platform-and-privacy`).

## Risks
- **A confident wrong count.** Mitigated by the `unclear` pocket, the grid check, the two-frame vote and the gate; not removed. A wrong number found in the gate or in use stops the rollout.
- **Time.** A model call may take several seconds; up to four frames are asked when frames disagree. The browser waits 15 s per call. Measured in the gate; if too slow, the browser timeout is a separate change.
- **Cost.** Every frame is one paid call (two normally, four at most), shared with the app's limit of 30 cloud calls a minute (`guard.py`). Metered (decision 6).
- **Privacy.** Strip photos leave the device for Anthropic when `vlm` is chosen (decision 6).
- **Model changes.** A model id can be retired or change behaviour. `POCKET_VLM_MODEL` is a setting, and the gate is re-run when it changes.
- **Same strip, same mistake.** Two frames of one strip can share one misreading, so the vote does not catch everything. Only the gate measures this.
