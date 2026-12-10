# vision-model-pill-count Specification

## Purpose

Count the tablets and empty pockets of a blister strip by having a vision model on OpenRouter read it pocket by pocket, speak a number only when sure, and count without first reading the label.

## Requirements

### Requirement: Vision model pocket detector
With `POCKET_DETECTOR=vlm` the system SHALL count tablets with the OpenRouter vision models in `POCKET_VLM_MODELS`, tried in order and reached with `OPENROUTER_API_KEY`. It SHALL move to the next model only when one fails, never because one refused to count. Without the key it SHALL report `key_not_set` and ask no model. It SHALL never be the default, each call SHALL be metered as `openrouter`, and only the prepared photo and the fixed instruction SHALL be sent.

#### Scenario: Chosen in settings
- **WHEN** `POCKET_DETECTOR` is `vlm` and `OPENROUTER_API_KEY` is set
- **THEN** a strip check asks the first model once per frame, and `/api/status` reports `visionFallback` as true

#### Scenario: Key not set
- **WHEN** `POCKET_DETECTOR` is `vlm` and `OPENROUTER_API_KEY` is not set
- **THEN** the check returns the error `key_not_set`, no request leaves the server, and `/api/status` reports `visionFallback` as false

#### Scenario: Model list setting
- **WHEN** `POCKET_VLM_MODELS` names two other models
- **THEN** those two are tried in that order instead of the defaults

#### Scenario: Default model list
- **WHEN** `POCKET_VLM_MODELS` is not set
- **THEN** `google/gemini-3-flash-preview` is asked first, then `google/gemma-4-31b-it:free`, then `nvidia/nemotron-3.5-super-vl:free`

#### Scenario: Next model after a failure
- **WHEN** the first model answers with status 429 or in no usable form and the second answers correctly
- **THEN** the second model's reading is used

#### Scenario: Refusal is final
- **WHEN** the first model answers correctly but marks a pocket `unclear`
- **THEN** no other model is asked and the check gives no count

#### Scenario: Every model fails
- **WHEN** every listed model times out or answers with a status other than 200
- **THEN** the check returns the error `unavailable` (or `rate_limited` when the last failure was 429) and the app keeps running

#### Scenario: Photo and instruction only
- **WHEN** a model is asked
- **THEN** the request holds the prepared photo and the fixed instruction and no question, label text, history or key other than the authorization header

#### Scenario: Not the default
- **WHEN** `POCKET_DETECTOR` is not set
- **THEN** the Roboflow detector is used, as today

### Requirement: Colour strip preparation
Before a frame is sent the system SHALL prepare it for counting, in colour: even out brightness on the lightness channel only, sharpen lightly, and size the longest side to at most 1024 pixels without enlarging. It SHALL crop and straighten the strip only when `STRIP_CROP` is `on` and an outline is found, and SHALL NOT send a frame whose sharpness is below `STRIP_MIN_SHARPNESS` (default 12). The label-reading cleanup SHALL stay as it is.

#### Scenario: Strip cropped and straightened
- **WHEN** `STRIP_CROP` is `on` and a frame holds one strip tilted on a plain table
- **THEN** the picture sent is the strip, upright, with the table cut away

#### Scenario: Not cropped by default
- **WHEN** `STRIP_CROP` is not set and a frame holds one strip on a plain table
- **THEN** the whole frame is prepared and sent, so a patterned background can never be taken for the strip

#### Scenario: No strip outline found
- **WHEN** `STRIP_CROP` is `on` and no strip outline is found in the frame
- **THEN** the whole frame is prepared and sent

#### Scenario: Colours kept
- **WHEN** a frame of green capsules is prepared
- **THEN** the picture sent is a colour picture whose capsules are still green

#### Scenario: Large frame sized down
- **WHEN** a 1920 by 1080 frame is prepared
- **THEN** the picture sent has a longest side of 1024 pixels

#### Scenario: Small frame not enlarged
- **WHEN** a 640 by 360 frame is prepared
- **THEN** the picture sent is still 640 by 360

#### Scenario: Too blurry to send
- **WHEN** the frame's sharpness is 8 and `STRIP_MIN_SHARPNESS` is the default
- **THEN** no model is asked, the check gives no count, and the reason `blurry` is logged

#### Scenario: Sharpness setting
- **WHEN** `STRIP_MIN_SHARPNESS` is 5 and the frame's sharpness is 8
- **THEN** the frame is prepared and sent

#### Scenario: Label reading unchanged
- **WHEN** the browser cleans frames to read a label
- **THEN** it still uses `web/js/io/cleanup.js` and receives no change from this requirement

### Requirement: Pocket by pocket reading
The system SHALL instruct the model, at temperature 0, to answer with one short JSON object: the side shown, the number of strips, and one string per row of pockets with a letter per pocket (`P` tablet, `E` empty, `U` unclear). A passing answer (see "No guessed count") SHALL give the common detector result with `count` set to the `P` pockets and one entry per `P` and `E` pocket.

#### Scenario: Clear strip counted
- **WHEN** the model answers side `clear`, 1 strip and two rows of 5 letters holding 4 `P` and 6 `E`
- **THEN** the result has `count` 4, 4 entries in `full`, 6 in `empty` and `strips` 1

#### Scenario: Full strip
- **WHEN** the model answers six rows of `PPPPP`
- **THEN** the result has `count` 30 and no entry in `empty`

#### Scenario: Last tablet taken
- **WHEN** the model answers one row `EEEE`
- **THEN** the result has `count` 0 and 4 entries in `empty`

#### Scenario: Answer wrapped in text
- **WHEN** the model puts its JSON object inside a code block or after a sentence
- **THEN** the object is found and read as if it stood alone

### Requirement: No guessed count
The system SHALL return no count, and no pocket, when the model marks any pocket `unclear`, sees the foil side, sees no strip or more than one, gives rows of different lengths, or gives no valid JSON object. `strips` SHALL still carry the number of strips seen.

#### Scenario: One unclear pocket
- **WHEN** the model marks 9 pockets clearly and 1 `U`
- **THEN** the result has no `count`, no entry in `full` or `empty`, and the reason `unclear` is logged

#### Scenario: Foil side
- **WHEN** the model answers side `foil`
- **THEN** the result has no `count`

#### Scenario: Two strips
- **WHEN** the model answers 2 strips
- **THEN** the result has no `count` and `strips` is 2

#### Scenario: Grid does not add up
- **WHEN** the model answers two rows, one of 5 letters and one of 4
- **THEN** the result has no `count` and the reason `inconsistent` is logged

#### Scenario: No valid answer
- **WHEN** the model answers in plain text with no JSON object, with an object missing a required field, or with a letter that is not `P`, `E` or `U`
- **THEN** the result has no `count` and the reason `bad_answer` is logged

### Requirement: Vision model reading logged
For each check with this detector the existing `flow=strip` line SHALL also carry the model id, the side, the strips, rows and columns, whether the picture was cropped, the sharpness, the numbers of pill, empty and unclear pockets, and, when there is no count, a reason from `not_set`, `rate_limited`, `unavailable`, `blurry`, `unclear`, `foil`, `strips`, `inconsistent`, `bad_answer` or `nothing_found`. It SHALL hold no image, no key and no text written by the model.

#### Scenario: Counted reading logged
- **WHEN** a check counts 4 pills and 6 empty pockets on a 2 by 5 strip
- **THEN** the line has detector `vlm`, the model id, side `clear`, rows 2, columns 5, pills 4, empty 6, unclear 0 and no reason

#### Scenario: Refused reading logged
- **WHEN** a check finds 1 unclear pocket
- **THEN** the line has unclear 1 and the reason `unclear`

#### Scenario: Blurry frame logged
- **WHEN** a frame is not sent for being too blurry
- **THEN** the line has the frame's sharpness and the reason `blurry`, and no model id

#### Scenario: Nothing but numbers and names
- **WHEN** any check is logged
- **THEN** the line holds no image data, no key and no free text from the model

### Requirement: Approximate count when a few pockets are unclear
When a clear strip is seen with at most 2 pockets `unclear` and at least one tablet, the server SHALL return no `count` but an `approx` reading of the tablets, empty pockets and unclear pockets seen.

#### Scenario: One unclear pocket
- **WHEN** the model reads 29 tablets, 0 empty and 1 `U`
- **THEN** the result has no `count` and `approx` of 29 tablets and 1 unclear

#### Scenario: Too many unclear pockets
- **WHEN** the model marks 3 or more pockets `U`
- **THEN** the result has no `count` and no `approx`

### Requirement: The reading names the problem
The detector result SHALL carry the reason a reading gave no count (`unclear`, `blurry`, `foil`, `strips`, `inconsistent` or `bad_answer`) as `problem`.

#### Scenario: Unclear pockets named
- **WHEN** the model marks a pocket `unclear` and no approximate reading is possible
- **THEN** the result has `problem` of `unclear`

#### Scenario: Blurry frame named
- **WHEN** a frame is refused as too blurry
- **THEN** the result has `problem` of `blurry`
