## ADDED Requirements

### Requirement: Vision model pocket detector
With `POCKET_DETECTOR=vlm` the system SHALL count tablets with the vision-language model named in `POCKET_VLM_MODEL` (default in design decision 2), reached with `ANTHROPIC_API_KEY`. Without the key the detector SHALL report `key_not_set` and the model SHALL NOT be asked. It SHALL never be the default detector, and each call SHALL be metered as `anthropic-vision`.

#### Scenario: Chosen in settings
- **WHEN** `POCKET_DETECTOR` is `vlm` and `ANTHROPIC_API_KEY` is set
- **THEN** a strip check asks the vision model once per frame, and `/api/status` reports `visionFallback` as true

#### Scenario: Key not set
- **WHEN** `POCKET_DETECTOR` is `vlm` and `ANTHROPIC_API_KEY` is not set
- **THEN** the check returns the error `key_not_set`, no request leaves the server, and `/api/status` reports `visionFallback` as false

#### Scenario: Model setting
- **WHEN** `POCKET_VLM_MODEL` is set to another model id
- **THEN** that model is asked instead of the default

#### Scenario: Not the default
- **WHEN** `POCKET_DETECTOR` is not set
- **THEN** the Roboflow detector is used, as today

#### Scenario: Service error
- **WHEN** the model service times out or answers with a status other than 200
- **THEN** the check returns the error `unavailable` (or `rate_limited` for 429) and the app keeps running

### Requirement: Pocket by pocket reading
The system SHALL ask the model, at temperature 0 and through one forced tool call, for the side shown, the number of strips, the rows and columns of pockets, and each pocket as `pill`, `empty` or `unclear`. When the answer passes every check in "No guessed count", it SHALL return the common detector result with `count` set to the pockets marked `pill` and one entry per pill and empty pocket.

#### Scenario: Clear strip counted
- **WHEN** the model answers side `clear`, 1 strip, 2 rows, 5 columns, 4 pockets `pill` and 6 `empty`
- **THEN** the result has `count` 4, 4 entries in `full`, 6 in `empty` and `strips` 1

#### Scenario: Full strip
- **WHEN** the model answers 6 rows, 5 columns and 30 pockets `pill`
- **THEN** the result has `count` 30 and no entry in `empty`

#### Scenario: Last tablet taken
- **WHEN** the model answers 1 row, 4 columns and 4 pockets `empty`
- **THEN** the result has `count` 0 and 4 entries in `empty`

#### Scenario: Browser vote unchanged
- **WHEN** two frames read this way both give `count` 4
- **THEN** the browser accepts 4 by its existing vote, with no browser change

### Requirement: No guessed count
The system SHALL return no count, and no pocket, when the model marks any pocket `unclear`, sees the foil side, sees no strip or more than one, gives a pocket list that does not match its rows times columns or repeats a pocket, or gives no valid tool answer. `strips` SHALL still carry the number of strips seen.

#### Scenario: One unclear pocket
- **WHEN** the model marks 9 pockets clearly and 1 `unclear`
- **THEN** the result has no `count`, no entry in `full` or `empty`, and the reason `unclear` is logged

#### Scenario: Foil side
- **WHEN** the model answers side `foil`
- **THEN** the result has no `count`, so the browser asks to show the side where the tablets show through clear plastic

#### Scenario: Two strips
- **WHEN** the model answers 2 strips
- **THEN** the result has no `count` and `strips` is 2, so the browser asks to show one strip

#### Scenario: Grid does not add up
- **WHEN** the model answers 2 rows and 5 columns but lists 9 pockets, or lists the same row and column twice
- **THEN** the result has no `count` and the reason `inconsistent` is logged

#### Scenario: No valid answer
- **WHEN** the model answers in plain text, or with a tool answer missing a required field
- **THEN** the result has no `count` and the reason `bad_answer` is logged

### Requirement: Vision model reading logged
For each check with this detector the existing `flow=strip` line SHALL also carry the model id, the side, the strips, rows and columns, the numbers of pill, empty and unclear pockets, and, when there is no count, a reason from `not_set`, `down`, `rate_limited`, `unavailable`, `unclear`, `foil`, `strips`, `inconsistent`, `bad_answer` or `nothing_found`. It SHALL hold no image, no key and no text written by the model.

#### Scenario: Counted reading logged
- **WHEN** a check counts 4 pills and 6 empty pockets on a 2 by 5 strip
- **THEN** the line has detector `vlm`, the model id, side `clear`, rows 2, columns 5, pills 4, empty 6, unclear 0 and no reason

#### Scenario: Refused reading logged
- **WHEN** a check finds 1 unclear pocket
- **THEN** the line has unclear 1 and the reason `unclear`

#### Scenario: Nothing but numbers and names
- **WHEN** any check is logged
- **THEN** the line holds no image data, no key and no free text from the model
