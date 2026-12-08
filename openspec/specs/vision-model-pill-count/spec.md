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

#### Scenario: Browser vote unchanged
- **WHEN** two frames read this way both give `count` 4
- **THEN** the browser accepts 4 by its existing vote, with no browser change

### Requirement: No guessed count
The system SHALL return no count, and no pocket, when the model marks any pocket `unclear`, sees the foil side, sees no strip or more than one, gives rows of different lengths, or gives no valid JSON object. `strips` SHALL still carry the number of strips seen.

#### Scenario: One unclear pocket
- **WHEN** the model marks 9 pockets clearly and 1 `U`
- **THEN** the result has no `count`, no entry in `full` or `empty`, and the reason `unclear` is logged

#### Scenario: Foil side
- **WHEN** the model answers side `foil`
- **THEN** the result has no `count`, so the browser asks to show the side where the tablets show through clear plastic

#### Scenario: Two strips
- **WHEN** the model answers 2 strips
- **THEN** the result has no `count` and `strips` is 2, so the browser asks to show one strip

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

### Requirement: Count without reading the label
When the user asks how many tablets there are or are left, the system SHALL count the strip first and SHALL NOT read the name or expiry for that answer. It SHALL read the label only when a detector sees used pockets without how many the strip holds: once, without asking, for the printed pack size, asking to see the printed side only if the total is still unknown. A label already remembered SHALL still be used, so its warnings come first.

#### Scenario: Asked for the count
- **WHEN** the user asks how many tablets are left and a detector counts 4 in two agreeing frames
- **THEN** the system says it can see 4 tablets and no label has been read

#### Scenario: Used pockets, pack size printed on the same side
- **WHEN** the detector sees 3 used pockets and no count, and the one label read finds a pack size of 10
- **THEN** the system says the strip holds 10, 3 are used and 7 should be left, with no request to the user

#### Scenario: Used pockets, pack size not printed
- **WHEN** the detector sees 3 used pockets and the one label read finds no pack size
- **THEN** the system says it can see 3 used and asks once to see the side that says how many the strip holds, reads it, and then answers

#### Scenario: Label already known
- **WHEN** the label of this strip was read earlier in the session and it has expired
- **THEN** the expired warning comes first and the count follows, and the label is not read again

#### Scenario: Count not found
- **WHEN** no count can be accepted
- **THEN** the reason and the one request are the same as before this requirement

#### Scenario: Name or expiry asked after a count
- **WHEN** the user has been told the count and then asks for the name or the expiry
- **THEN** the label is read for that answer as for any label question, and the count already given stays on the screen

#### Scenario: Count asked after the name or expiry
- **WHEN** the user has been told the name or expiry and then asks how many tablets are left
- **THEN** the label is not read again and the answer is the count

### Requirement: Empty pockets are told
When a detector reads every pocket and a count is accepted, the answer SHALL also say how many pockets are empty, including none. The empty number is subject to the same agreement between frames as the count, and when frames do not agree on it the count is said alone. A detector that reports only the used pockets is not affected.

#### Scenario: Tablets and empty pockets
- **WHEN** the vision model reads 4 pockets with a tablet and 3 empty, in two agreeing frames
- **THEN** the system says it can see 4 tablets and that 3 pockets are empty

#### Scenario: One empty pocket
- **WHEN** the reading is 5 tablets and 1 empty
- **THEN** the system says it can see 5 tablets and that 1 pocket is empty

#### Scenario: Full strip
- **WHEN** the reading is 10 tablets and no empty pocket
- **THEN** the system says it can see 10 tablets and that none are empty

#### Scenario: Frames disagree on the empty number
- **WHEN** two frames agree on 4 tablets but give 2 and 3 empty
- **THEN** the system says it can see 4 tablets and does not say how many are empty

#### Scenario: Other languages
- **WHEN** the language is Hindi, Telugu or Kannada
- **THEN** the empty sentences are said in that language

### Requirement: Frames asked together
The system SHALL ask the two sharpest frames at the same time and, when they do not agree, the next two at the same time, and SHALL accept a count by the same agreement as before. The answer SHALL NOT wait for one frame before the next is sent.

#### Scenario: Two frames asked together
- **WHEN** the two sharpest frames are asked for a count
- **THEN** both requests are sent before either answer is back, and 4 is accepted when both give 4

#### Scenario: Frames disagree
- **WHEN** the first two frames give 4 and 5
- **THEN** the next two are asked together and a number is accepted only if at least two frames show it and no other number has as many

### Requirement: Approximate count when a few pockets are unclear
The system SHALL, when a clear strip is seen with at most 2 pockets `unclear` and at least one tablet, return no `count` but an `approx` reading of the tablets, empty pockets and unclear pockets seen. The browser SHALL accept an `approx` that at least two frames show and say it as "at least N tablets", never as a plain number, and SHALL NOT remember it as the strip's count.

#### Scenario: One unclear pocket
- **WHEN** the model reads 29 tablets, 0 empty and 1 `U` in two frames
- **THEN** the result has no `count` and `approx` of 29 tablets and 1 unclear, and the assistant says it can see at least 29 tablets and 1 pocket was unclear, without asking for the strip again

#### Scenario: Too many unclear pockets
- **WHEN** the model marks 3 or more pockets `U`
- **THEN** the result has no `approx` and the assistant asks for the strip again as before

#### Scenario: Frames differ on the approximate reading
- **WHEN** the frames give different approximate readings and no two are the same
- **THEN** nothing approximate is said, and an unclear frame is not counted as having seen nothing, so the next two frames are still asked

### Requirement: The request names the problem
The system SHALL carry the reason a reading gave no count (`unclear`, `blurry`, `foil`, `strips`, `inconsistent` or `bad_answer`) as `problem` in the detector result, and the browser SHALL ask for the strip again with a request that fits the most common `problem`, falling back to the request for `why` and then to the general request.

#### Scenario: Glare
- **WHEN** most frames give no count because of unclear pockets and no approximate reading is accepted
- **THEN** the assistant asks to hold the strip flat, tilt it away from shine and use good light

#### Scenario: Blurry frames
- **WHEN** the server refused the frames as too blurry
- **THEN** the assistant asks to hold still and use more light

#### Scenario: No problem given
- **WHEN** a detector gives no `problem`
- **THEN** the request is chosen by `why` exactly as before
