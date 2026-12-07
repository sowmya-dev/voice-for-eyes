# Design: pill-count-flow

## Context
The reported problem: asked how many tablets are left, the app says "I can't count the tablets. Please ask someone to count them." (`count.give_up`, `web/js/core/templates.js`). See [`proposal.md`](proposal.md).

**What was checked on 2026-12-06, and what was not:**
- The deployed model is the Roboflow RF-DETR NAS model `medicine-name-do0fl-fumpi-2-rfdetr-nas-t1--0d2a45` (the one in `.env.example`), trained on 636 images. Its own Test-set scores in the Roboflow page: mAP@50 75.6%, precision 80.4%, recall 67.5%, F1 73.3%, across all classes. The per-class chart at 42% confidence (bar heights read by eye from a screenshot, so approximate) showed `pill_present` about 12 found of about 13 and `no` about 40 of about 46; most misses were in the label-reading classes (`medicine`, `medicin…`). The test set holds only about 13 `pill_present` examples, so these scores are weak evidence for phone photos. The confusion matrix and the per-class precision and recall were not seen.
- The Docker copy of the app ran for about 3 hours with no keys (`/api/status`: every key `false`), so nothing in it could have reached Roboflow. After it was restarted with keys, `/api/status` showed `visionFallback: true` and Roboflow `ok`, but the browser test that followed sent no request to the backend (no `POST`, no `flow=` line). **The "can't count" answer has therefore not been reproduced against the model, and its cause is not known.**
- In the code, four separate causes all end in the same sentence: the server drops every prediction below 0.7 (`to_strip_result(minimum=0.7)` in `backend/app/strips.py`, a bar measured for an earlier model's `missing` class, `label-image-processing` decision 17); both frames must give exactly the same number (`countFrames` in `web/js/io/vision.js`); a service error comes back as an error object that the browser turns into "no count"; and fewer than two usable frames skips the model altogether.
- Two photos of the same strip were looked at by eye: the foil back, where the capsules are hidden (no camera can count those), and the clear front, 10 pockets with 4 green capsules and 6 used (the expected answer, 4).
- **Gate result (decision 1), 2026-12-06,** both photos run once through the app's own Roboflow call with the key set. The trained model, even at confidence 0.05, found no `pill_present` and no `no` pocket on the clear front: only `medicine_strip` at 0.13 and 0.05 and `expiry` at 0.06. On the foil back it found only an unnamed class at 0.16 and 0.07. SAM 3 (`POCKET_DETECTOR=sam3`, one call) outlined the strip at 0.90 and found exactly 4 `pill` at 0.55, 0.55, 0.55 and 0.54, which is the right count, but below its 0.7 bar (`SAM3_BAR`), so the app's own sam3 result for it is 0. In the saved SAM 3 trial the used pockets of one strip scored 0.55-0.68 (decision 20), the same range, so no bar separates them. **This is outcome A/B/C's outcome B: the trained model has not learned this strip, so no bar on its output can count it.**

**As built (2026-12-06):** `pocket_bar`, `to_strip_result(pocket_bar=...)`, `infer_strip` and the `flow=strip` line in `backend/app/strips.py`; `countFrames` (the vote and `why`) in `web/js/io/vision.js`; `COUNT_REQUEST_FOR` and the final answer in `web/js/core/assistant.js`; four sentences in `web/js/core/templates.js` and two headings in `web/strings.json` (en, hi, te, kn); `POCKET_CONFIDENCE` in `.env.example`. Tests: `backend/tests/test_pill_count.py` (13), 8 in `web/test/vision.test.js`, 7 in `web/test/asking.test.js`; backend 130 passed, 1 expected failure; web: everything passes, and `cleanup.test.js` cannot run here because `@techstark/opencv-js` is not installed (it fails the same without this change). Checked on the rebuilt Docker app: the green-capsule photo through `/api/vision/fallback` gives one log line with the model, the bar 0.7 and `why: nothing_found`. **Not checked:** the camera and the browser end to end (no count has been run through the app by a person since this change), and the Hindi, Telugu and Kannada wording by a native speaker. **Not fixed:** the green-capsule strip still gets no count, because the trained model sees nothing on it (see the gate result in Context).

## Design decisions

### 1. Find the cause before changing the number
- **Status:** Agreed (user, 2026-12-06: "update the spec documents ... then implement"); the gate was run, see Context.
- **Plain English:** Changing a threshold without knowing the confidences would be a guess, and in a medicine app a guess that makes the app say a wrong number is worse than saying nothing. So before the bar in decision 2 is set, the clear front of the strip is counted once in the running app with keys set, and the pocket confidences are read from the log (decision 5) and from Roboflow's own preview. This is a gate, not a task.
- **Pseudo-technical:** `gate: docker compose up -d --build; GET /api/status -> keys.roboflow && visionFallback; count the 10-pocket strip (4 left) 3 times in a fresh tab; read "flow=strip" lines; also upload the same photo to the model's Roboflow preview and record each box's class and confidence. Outcome A: pill_present in [0.42, 0.7) -> bar is the cause, decision 2 applies. Outcome B: pill_present < 0.42 or absent -> the model has not learned green soft capsules; add and label photos, retrain (outside this change), keep decisions 3-5. Outcome C: pill_present >= 0.7 -> the cause is later in the path; start from the log.`

### 2. A confidence bar of its own for the two pocket classes
- **Status:** Agreed that the bar becomes a setting (user, 2026-12-06). Its default 0.7 is the agent's choice from the gate and is Proposed: confirm it, or give a photo that supports a lower one.
- **Plain English:** The 0.7 bar was measured for a different model that only knew used pockets. The new model marks every pocket as pill or empty, and Roboflow's own chart for it is drawn at 42%. A bar that is too high hides real tablets, so the app says nothing. A bar that is too low counts empty pockets as tablets, so the app says too many. The gate found no photo where real pills scored between 0.42 and 0.7 (the green-capsule strip scored nothing at all), so there is no evidence for a lower bar and the default stays at today's 0.7. The bar is a setting, so it can be lowered later without code once the log (decision 5) shows pills being dropped. The server asks Roboflow from 0.2, so the log can show what was dropped; the result itself is unchanged.
- **Pseudo-technical:** `POCKET_CONFIDENCE = float(env("POCKET_CONFIDENCE") or 0.7) if 0.05 <= x <= 0.95 else 0.7 (warn once); to_strip_result(predictions, minimum=0.7, pocket_bar=POCKET_CONFIDENCE): class in POCKET_CLASSES -> compared with pocket_bar; other classes -> minimum; each accepted pocket box gets "confidence"; infer_strip: client.configure(InferenceConfiguration(confidence_threshold=min(pocket_bar, 0.2))), which exists in the installed inference_sdk.`

### 3. Vote across frames only when the first two disagree
- **Status:** Agreed (user, 2026-12-06)
- **Plain English:** Today two frames must show exactly the same number, so one blurry frame cancels the count. When the first two agree, nothing changes, which keeps the safe case as safe as it is. When they disagree, up to two more are asked and a number is accepted only if at least two frames show it and no other number has as many. A tie gives no count. This recovers a count from a hand-held, slightly shaky strip without ever picking between two equally likely numbers.
- **Pseudo-technical:** `vote(frames, used, post): usable = used.slice(0,4); if usable.length < 2: return {count:null, empty:null, why:'few_frames'}; results=[]; for i in 0..: results.push(await post(frames[usable[i]])); stop at i==1 if both give the same number, else continue to i==3. tally = counts of integer f.count (frames with no pocket of either class do not vote; they add to "nothing" instead); winner = number with votes >= 2 and strictly more than every other; same for the empty counts. Calls per attempt: 2 normally, at most 4 (the app's limit is 30 cloud calls a minute, shared, see Risks).`

### 4. Say why there is no count, and only ask when asking can help
- **Status:** Agreed (user, 2026-12-06)
- **Plain English:** The person is blind or has low vision, so "ask someone to count" with no reason, or "show me the strip again" when the service is simply down, wastes their time and trust. Each failure has its own short sentence. When the service is not working, the app says so and stops. When the model sees no pocket at all, it asks to show the side where the tablets show through clear plastic, held still in good light. On the green-capsule strip that side was already shown, so there the answer cannot fix the photo; it is still true, and the final answer asks someone to count. When the frames disagree it asks to hold still. The existing rule stays: one request per strip in a session, then an honest answer and back to the start.
- **Pseudo-technical:** `countFrames returns {count, empty, strips, why}; why = 'unavailable' (any frame returned {error}) | 'nothing_found' (reached, no pocket of either class in any frame) | 'disagree' (frames gave numbers with no winner) | 'few_frames' | null. assistant.count(): request = several ? one_strip : needTotal ? show_print : why==='unavailable' ? none (answer now) : why==='nothing_found' ? turn_strip : why==='disagree' ? hold_still : why==='few_frames' ? hold_still_light : show_strip; countAsked as today. New template keys: count.why_unavailable, count.turn_strip, count.hold_still, count.hold_still_light (English below; hi, te, kn written at build and checked, see Open decisions).`

### 5. One log line per check, with every confidence
- **Status:** Agreed (user, 2026-12-06)
- **Plain English:** The next time a count fails, the answer should be in the log, not in a screenshot of a dashboard. Each check writes the confidence of every pocket it kept and every pocket it dropped. Image data, keys and label text are never logged.
- **Pseudo-technical:** `flow("strip", detector, model, bar, kept=[{class, conf}], dropped=[{class, conf}], why?, image_bytes)`; `why` in `not_set | down | rate_limited | unavailable | nothing_found`; confidences rounded to 2 decimals. Extends the existing `flow("strip", ...)` in `vision_fallback`.

### 6. What this change leaves alone
- **Status:** Agreed (user, 2026-12-06)
- **Plain English:** Strips whose pills are hidden under opaque foil cannot be counted by any camera; the app will say so (decision 4) and the printed-total route already exists. Retraining the model on more strips, and the SAM 3 and Molmo detectors, are separate work. The rule of one request per strip is kept.
- **Pseudo-technical:** no change to `POCKET_DETECTORS`, `sam3_result`, `POCKET_CLASSES` or `countFrom` (the printed-total route).

## High-level architecture flow
```text
user: "how many tablets are left?"
  -> assistant.count() -> ports.using('tablet_counting') (banner if the Roboflow key is missing)
  -> camera frames -> clean() ranks them by sharpness -> used[]
  -> countFrames(vote):
        frame 1, frame 2 -> POST /api/vision/fallback -> strips.py
             agree  -> count
             differ -> frame 3, frame 4 -> winner (>=2 votes, strictly most) or none
  -> strips.py: Roboflow model -> predictions -> pocket bar (POCKET_CONFIDENCE) -> full / empty boxes with confidence
                -> flow=strip log line (kept, dropped, bar, why)
  -> result {count, empty, strips, why}
        count      -> speak "I can see N tablets" (or from the printed total)
        no count   -> speak the reason (decision 4); one request to reposition only if it can help; one more look
        still none -> speak the honest answer, ask someone to count, back to the landing screen
```

## Low-level component design
| Component | Responsibility | Interaction |
|---|---|---|
| `backend/app/strips.py` `to_strip_result` | accepts `pill_present` and `no` at `POCKET_CONFIDENCE`, other classes at 0.7; adds `confidence` to each box and the dropped ones to the result | called by `detect_strip` |
| `backend/app/strips.py` `infer_strip` | asks Roboflow for predictions from the bar down | `inference_sdk` client |
| `backend/app/strips.py` `vision_fallback` | writes the one log line | `flow()` |
| `web/js/io/vision.js` `countFrames` | the vote, `why` | `post(frame)` per frame, `used[]` |
| `web/js/core/assistant.js` `count()` | picks the request or the final answer from `why` | `ports.countTablets()`, `prompt()` |
| `web/js/core/templates.js`, `web/strings.json` | the four new sentences, in four languages | `seg()` |
| `.env.example` | documents `POCKET_CONFIDENCE` | none |

## Data contracts
```text
POST /api/vision/fallback {imageJpeg} -> {
   strip: Box | null,
   full:  [Box & {confidence}], empty: [Box & {confidence}],
   count?: int,                      // pill_present / no model only
   strips?: int,
   dropped?: [{class, confidence}],  // below the bar; for the log, may be omitted from the reply
   error?: 'off' | 'key_not_set' | 'down' | 'not_configured' | 'rate_limited' | 'unavailable'
}
countFrames(frames, used, post) -> { count: int | null, empty: int | null, strips: int,
                                     why: 'unavailable' | 'nothing_found' | 'disagree' | 'few_frames' | null }
.env: POCKET_CONFIDENCE=0.45        # 0.05 to 0.95; anything else uses 0.45
log:  flow=strip {"detector": "...", "model": "...", "bar": 0.45,
                  "kept": [["pill_present", 0.91], ...], "dropped": [["pill_present", 0.31]],
                  "why": null, "image_bytes": 123456}
```

| String key | en |
|---|---|
| `count.why_unavailable` | The counting service is not available right now. Please ask someone to count them. |
| `count.turn_strip` | I can't see any tablets. Please show the side where the tablets show through clear plastic, and hold it still in good light. |
| `count.hold_still` | I got different numbers. Please hold the strip still, in good light. |
| `count.hold_still_light` | The picture was too blurry. Please hold still and use more light. |

## Tool schemas
No new route. `/api/vision/fallback` gains `confidence` on each pocket, optional `dropped`, and the existing `error` values are read by the browser instead of being lost. One new `.env` setting: `POCKET_CONFIDENCE`.

## Agent flow
`count` intent -> capture frames -> vote (2 frames, up to 4) -> count: speak it, offer next -> no count: speak the reason from `why`; if a request can help and the strip has not had its one request, ask and look once more; else speak the honest answer and return to the start. The conversation agent and the cloud prompts are unchanged.

## Open decisions
- The default bar (decision 2) stays 0.7. Lowering it needs a photo where real pills score under 0.7, and about 10 hand-counted strips. Recommendation: keep 0.7, read the new log in use, then decide.
- **The green-capsule strip is not fixed by this change.** The trained model sees nothing on it (gate result). Recommendation, outside this repository: add and label 20-30 photos of clear-pocket capsule strips in Roboflow and retrain. Option inside it: let `POCKET_DETECTOR=sam3` count it (right here, 4 of 4 at 0.55), which means a bar of about 0.5 for SAM 3 and the overcount risk of decision 20 (used pockets 0.55-0.68); not done, because the trial found it wrong on one half-used strip.
- Whether the vote (decision 3) is safe enough is checked with tests here; it has not been run on live strips.
- The traceability table says "at most 3 times" for the whole-strip request, but the `failure-recovery` spec and the code say once per strip. Not changed here. Recommendation: keep once; correct the table in a separate edit.
- Hindi, Telugu and Kannada wording of the four new sentences needs a native speaker's check, as the other fixed lines had. Recommendation: build, then correct after the check.
- Whether a model that has never seen green soft capsules needs more training photos is decided by outcome B of the gate, and is Roboflow work outside this repository.
- Once decisions 2 and 3 are Agreed, edit in place the two sentences of `label-image-processing` named in the proposal (G3).

## Risks
- A bar that is too low can count an empty pocket as a tablet and say a number that is too high. That is why the default stays 0.7; the vote does not protect against it, because every frame can make the same mistake.
- Up to 4 calls per attempt and 8 for a second look, against a limit of 30 cloud calls a minute shared by every cloud feature. Normal use (2 calls) is unchanged; a long session of retries could hit the limit and give `rate_limited`, which the app now says out loud.
- The server and the browser must agree on the new fields; an older browser tab with a newer server only misses the reason and the vote, and answers as it does today.
- Strips with hidden pills still get no number; the app now says why and asks someone to count.
