# pill-count-flow Specification

## Purpose

TBD - created by archiving change pill-count-flow. Update Purpose after archive.

## Requirements

### Requirement: Pocket confidence bar
For a model whose classes mark each pocket as holding a pill (`pill_present`) or empty (`no`), the system SHALL accept a pocket at or above `POCKET_CONFIDENCE` (a number from 0.05 to 0.95, default 0.7), as a setting of their own, and SHALL carry each accepted pocket's confidence in the result. It SHALL ask Roboflow for predictions from 0.2 or the bar if lower, so a pocket below the bar can be logged. Every other class, and any other detector, SHALL keep the bar it has today.

#### Scenario: Pill above the bar is counted
- **WHEN** the model returns one `pill_present` pocket at 0.75 and the bar is the default
- **THEN** it is counted as a full pocket and carries the confidence 0.75

#### Scenario: Pill below the bar is dropped
- **WHEN** the model returns one `pill_present` pocket at 0.55 and the bar is the default
- **THEN** it is not counted

#### Scenario: Bar set in settings
- **WHEN** `POCKET_CONFIDENCE` is 0.5 and the model returns a `pill_present` pocket at 0.55
- **THEN** it is counted

#### Scenario: Setting not a number
- **WHEN** `POCKET_CONFIDENCE` is `high`
- **THEN** the bar is 0.7 and a warning is logged once

#### Scenario: Roboflow asked from a low floor
- **WHEN** the bar is the default
- **THEN** Roboflow is asked for predictions from 0.2, and a pocket at 0.55 is not counted but is reported as dropped

#### Scenario: Other classes keep their bar
- **WHEN** another model returns a `full_cavity` pocket at 0.55
- **THEN** it is ignored, as the 0.7 bar of the strip model chain still applies to it

### Requirement: Count by vote across frames
The system SHALL accept the number that the two sharpest colour frames both give. When they differ, it SHALL ask up to two more frames and accept the number given by at least two frames and by more frames than any other number, else no count. A frame with no pocket of either class SHALL NOT vote. With fewer than two usable frames no count SHALL be accepted. Empty pockets SHALL be decided the same way.

#### Scenario: First two frames agree
- **WHEN** the two sharpest frames both show 4 `pill_present` pockets
- **THEN** 4 is the count and the model is asked about no more than those two frames

#### Scenario: More frames settle a disagreement
- **WHEN** four frames show 4, 5, 4 and 4 `pill_present` pockets
- **THEN** 4 is the count

#### Scenario: No clear winner
- **WHEN** four frames show 4, 5, 4 and 5 `pill_present` pockets
- **THEN** no count is accepted

#### Scenario: Frame with no pockets does not vote
- **WHEN** the first three frames show 4, no pocket at all, and 4
- **THEN** 4 is the count

#### Scenario: Too few usable frames
- **WHEN** the camera gives fewer than two usable frames
- **THEN** no count is accepted and the model is not asked

#### Scenario: Empty pockets decided the same way
- **WHEN** four frames show 6, 7, 6 and 6 `no` pockets
- **THEN** 6 used pockets are reported

### Requirement: Reason for no count
When no count is accepted, the system SHALL say why in plain words, in the current language, and ask the person to show the strip again only when that can help: not when the counting service is not working; show the side where tablets show through clear plastic when no pocket is found; hold it still when frames disagree; hold still with more light when frames are too few. The existing requests, the one request per strip and the honest final answer SHALL stay.

#### Scenario: Counting service not working
- **WHEN** the model service is down or its key is not set
- **THEN** the answer says the counting service is not available, asks someone to count, and does not ask the person to show the strip again

#### Scenario: Nothing found asks for the clear side
- **WHEN** the model is reached and finds no pocket of either kind in any frame
- **THEN** the answer asks the person to show the side where the tablets show through clear plastic, held still in good light, states no number, and looks once more

#### Scenario: Frames disagree asks to hold still
- **WHEN** four frames show 4, 5, 4 and 5 `pill_present` pockets
- **THEN** the answer asks the person to hold the strip still, states no number, and looks once more

#### Scenario: Too few frames asks for steadiness and light
- **WHEN** the camera gives fewer than two usable frames
- **THEN** the answer asks the person to hold still and use more light, and states no number

#### Scenario: Still no count after the one request
- **WHEN** the count is still not accepted after the one request for that strip
- **THEN** the answer says it cannot tell how many are left, asks someone to count them, and the app returns to the landing screen

#### Scenario: Reason in another language
- **WHEN** the current language is Hindi and no pocket of either kind is found
- **THEN** the request to turn the strip is in Hindi

### Requirement: Count log
For each strip check the server SHALL write one log line that says which detector and model answered, the confidence of every pocket it accepted and of every pocket it dropped for being below the bar (rounded to two decimals, with the class), the bar in use, and, when nothing was accepted, the reason: `not_set`, `down`, `rate_limited`, `unavailable` or `nothing_found`. The line SHALL hold no image, no key and no label text.

#### Scenario: Accepted pockets logged
- **WHEN** a check finds 4 `pill_present` pockets at 0.91, 0.88, 0.82 and 0.75 and 6 `no` pockets above the bar
- **THEN** the line lists those confidences with their classes and the bar

#### Scenario: Dropped pockets logged
- **WHEN** a check finds a `pill_present` pocket at 0.31
- **THEN** the line lists 0.31 as dropped

#### Scenario: Service error logged
- **WHEN** the model service raises an error
- **THEN** the line gives the reason `unavailable` and no confidences

#### Scenario: Nothing in the log but numbers
- **WHEN** a check is logged
- **THEN** the line holds no image data, no key and no text read from a label
