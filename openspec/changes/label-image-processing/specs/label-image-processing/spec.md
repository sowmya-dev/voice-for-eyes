# Spec Delta

## Purpose
Gets trustworthy text from blurred, glared and embossed labels captured by shaky hands.

## ADDED Requirements

### Requirement: Multi-frame cleanup
The system SHALL select the five sharpest frames by Laplacian variance, then align and average them to reduce noise and glare.

#### Scenario: Shaky capture
- **WHEN** a label is captured with shaky hands
- **THEN** the five sharpest frames are aligned and averaged

### Requirement: Image enhancement
The system SHALL denoise the averaged image, apply CLAHE contrast enhancement, sharpen it and upscale it 2x.

#### Scenario: Enhanced copy
- **WHEN** the frames have been averaged
- **THEN** an image is produced with all four enhancements applied

### Requirement: Embossed text copy
The system SHALL also generate a binarised copy of the image for embossed text.

#### Scenario: Embossed expiry
- **WHEN** a label is processed
- **THEN** a binarised copy is available to OCR

### Requirement: Two-copy agreement
The system SHALL run OCR on every processed image and accept a name, expiry, dosage or count only when two copies agree.

#### Scenario: Agreement
- **WHEN** two processed copies read the same value
- **THEN** the value is accepted

#### Scenario: No agreement
- **WHEN** no two copies read the same value
- **THEN** the value is treated as unreadable and is not spoken

### Requirement: Difficult labels
The system SHALL read medicine names and expiry from blurred, glared and embossed sample strips.

#### Scenario: Sample strips
- **WHEN** the blurred, glared and embossed sample strips are processed
- **THEN** each accepted name and expiry matches the printed text, and anything unaccepted is reported unreadable

### Requirement: Turned label
A strip can print the name and the expiry in different directions, so orientation SHALL be chosen per field. When the upright reading lacks the medicine name or the expiry, the system SHALL read the averaged copy turned by 90, 180 and 270 degrees, and for each missing field SHALL confirm it with a second copy at a turn whose read found it, accepting the field only when the two copies agree. Fields accepted upright SHALL be kept. Text positions SHALL be reported in the camera's own orientation. When the upright reading gives both the name and the expiry, the system SHALL NOT read any turned copy.

#### Scenario: Upside-down strip
- **WHEN** the strip is held upside down
- **THEN** the system reads the name and expiry from the copy turned by 180 degrees

#### Scenario: Sideways strip
- **WHEN** the strip is held sideways
- **THEN** the system reads the label from the copy turned by 90 or 270 degrees, and any movement request uses directions in the camera's orientation

#### Scenario: Upright strip
- **WHEN** the upright reading gives the name and the expiry
- **THEN** no turned copy is read

#### Scenario: Vertical name, horizontal expiry
- **WHEN** the expiry is printed across the strip and the name runs along it, vertically
- **THEN** the expiry is accepted from the upright copies and the name from the turned copies, in the same read

### Requirement: Shake with rotation
The system SHALL align each frame to the sharpest frame for small rotations as well as shifts before averaging. If rotation alignment fails for a frame, the system SHALL use the shift-only alignment for that frame.

#### Scenario: Tilting hand
- **WHEN** the frames differ by a small rotation
- **THEN** the averaged copy stays about as sharp as the sharpest frame

#### Scenario: Alignment fails
- **WHEN** rotation alignment cannot be worked out for a frame
- **THEN** that frame is aligned by shift only and cleaning still finishes

### Requirement: Colour frames for counting
The system SHALL send the two sharpest original colour frames to the strip model, not the cleaned black-and-white copies, and SHALL accept a count of full pockets, or a number of empty pockets, only when both frames give the same number.

#### Scenario: Counted from colour frames
- **WHEN** both colour frames show the whole strip with the same number of full pockets
- **THEN** that number is the count

#### Scenario: Frames disagree
- **WHEN** the two frames give different counts
- **THEN** no count is accepted

#### Scenario: Empty pockets agree
- **WHEN** a model with no full-pocket class finds 3 empty pockets in both frames and no strip
- **THEN** 3 empty pockets are reported, and no count of full pockets

### Requirement: Strip model chain
The system SHALL try each strip model listed in `ROBOFLOW_MODEL_ID` in order, rename predicted classes through `ROBOFLOW_CLASS_MAP` before using them, and use the first model that finds at least one full or empty pocket. Predictions below 0.7 confidence SHALL be ignored. A model id without a workspace (no `/`) SHALL get `ROBOFLOW_WORKSPACE_ID` in front of it; one that still has no workspace SHALL NOT be called, and a warning SHALL be logged once.

#### Scenario: First model finds nothing
- **WHEN** the first model finds no pockets and the second model finds some
- **THEN** the second model's result is used

#### Scenario: Class names mapped
- **WHEN** a model's classes are named differently and `ROBOFLOW_CLASS_MAP` maps them to `medicine_strip`, `full_cavity` and `empty_cavity`
- **THEN** its predictions are used as those classes

#### Scenario: Workspace added to the model id
- **WHEN** `ROBOFLOW_MODEL_ID` is `medicine-name-2` and `ROBOFLOW_WORKSPACE_ID` is `my-workspace`
- **THEN** the model `my-workspace/medicine-name-2` is called

#### Scenario: Model id without a workspace
- **WHEN** `ROBOFLOW_MODEL_ID` has no `/` and `ROBOFLOW_WORKSPACE_ID` is not set
- **THEN** no model is called, the strip-detection fallback is reported off, and a warning is logged once

#### Scenario: No model finds a strip
- **WHEN** no listed model finds a full or empty pocket
- **THEN** no count is accepted and the existing whole-strip retries apply

### Requirement: Count needs a full pocket
The system SHALL accept a count of the full pockets it can see only when the whole strip and at least one full pocket are found, so that a model that cannot see tablets never reports zero. A model with no full-pocket class SHALL only report empty pockets, for the count worked out from the printed total. A detector that gives no strip outline SHALL NOT give a count on its own, because a strip cut off by the frame cannot be told from a whole one. The exception is a model whose classes mark each pocket it sees as holding a pill (`pill_present`) or empty (`no`): its count SHALL be the number of `pill_present` pockets, with no strip outline and no printed text needed, and a count of zero SHALL be accepted when only `no` pockets are found. These two class names SHALL be read without `ROBOFLOW_CLASS_MAP`.

#### Scenario: Model without a full-pocket class
- **WHEN** the strip and empty pockets are found but no full pocket
- **THEN** no count is accepted

#### Scenario: Full pockets found
- **WHEN** the whole strip and at least one full pocket are found
- **THEN** the number of full pockets is the count

#### Scenario: No outline, no count
- **WHEN** a detector without the `pill_present` and `no` classes points at 7 tablets but gives no strip outline, and no other detector gives one
- **THEN** no count is accepted

#### Scenario: Pockets with and without a pill
- **WHEN** both colour frames find 6 `pill_present` and 4 `no` pockets
- **THEN** 6 is the count, with no strip outline and no printed text

#### Scenario: Only empty pockets
- **WHEN** both colour frames find 4 `no` pockets and no `pill_present` pocket
- **THEN** 0 is the count

### Requirement: Pills found by name
The system SHALL support a pocket detector that finds tablets and capsules by name on any kind of strip, with no model trained on that strip: `sam3` (SAM 3 concept segmentation on Roboflow, which outlines every "capsule", every "pill" and every "blister pack"), behind the pocket-detector adapter and chosen with `POCKET_DETECTOR=sam3`. Its reply SHALL be turned into the result every pocket detector gives (the strip outline, the full pockets and the empty pockets), together with how many strips it outlined. Only pills that lie inside the strip outline SHALL be counted, so that loose pills and pictures of pills on a box are left out, and anything below a confidence of 0.7 SHALL be dropped. When at least one "capsule" lies inside the outline at 0.7 or more, those capsules SHALL be the full pockets and the "pill" detections SHALL NOT be used; otherwise the "pill" detections SHALL be. When more than one strip is outlined, or none, no strip and no pockets SHALL be returned. The detector SHALL NOT be the default until it has passed the trial in `design.md`.

#### Scenario: Pills on the strip
- **WHEN** `sam3` is chosen and a whole strip with 6 capsules is shown with 3 loose capsules beside it
- **THEN** the strip outline and 6 full pockets are returned

#### Scenario: Picture on the box
- **WHEN** capsules are printed on a box that is in view beside the strip
- **THEN** they are not counted

#### Scenario: Used pockets below the bar
- **WHEN** used pockets are detected with a confidence below 0.7
- **THEN** they are not counted as full

#### Scenario: Capsules found by name
- **WHEN** a strip of 10 pockets holds 4 green capsules and 6 used pockets, "capsule" gives 4 capsules at 0.92 to 0.93 and nothing else at 0.7 or more, and "pill" gives 4 at 0.55 or less
- **THEN** 4 full pockets are returned

#### Scenario: Used pockets named a capsule
- **WHEN** "capsule" also marks used pockets, at 0.51 to 0.59
- **THEN** they are not counted, and only the 2 capsules at 0.84 or more are

#### Scenario: Tablets fall back to pill
- **WHEN** "capsule" finds nothing at 0.7 or more inside the outline of a strip of 25 tablets
- **THEN** the "pill" detections inside the outline at 0.7 or more are the full pockets

#### Scenario: More than one strip
- **WHEN** two strips are outlined in the frame
- **THEN** no strip and no pockets are returned, and the result says that two strips were seen

#### Scenario: Chosen, not the default
- **WHEN** `POCKET_DETECTOR` is not set
- **THEN** SAM 3 is not called

### Requirement: Label read by two readers
When the conversation agent is available, the text read from a label SHALL also be read by Sarvam's model, which returns the brand name, the generic line, the per-strip count and every label with its value as it understands the layout, values out of line with their labels included. Nothing the model returns SHALL be used unless it is found in the text read from the label. The model's reading SHALL fill what the rules did not find (a name from large letters that is not a maker's name, the generic line, the per-strip count, entries), and SHALL NOT replace what the rules found. The expiry SHALL be accepted when the two readers agree, or when only one of them found one and it passes the date rules; when they give different expiries, neither SHALL be used. Without the model, the rules alone SHALL read the label.

#### Scenario: Misaligned values understood
- **WHEN** the rules cannot pair a machine-printed date and the model pairs it with "Exp. Date"
- **THEN** that expiry is used, as the value is in the text and is a valid date

#### Scenario: Value not in the text
- **WHEN** the model returns a batch number or date that the text read from the label does not contain
- **THEN** it is dropped

#### Scenario: Readers disagree on the expiry
- **WHEN** the rules read one expiry and the model another
- **THEN** no expiry is accepted, and the expiry is said as not found

#### Scenario: No model
- **WHEN** the conversation agent is unavailable
- **THEN** the rules alone read the label, as before

### Requirement: Molmo points at the pills
The system SHALL support `molmo` (Molmo on OpenRouter) as a pocket detector that points at each tablet or capsule and gives no strip outline, behind the pocket-detector adapter. Nothing Molmo writes SHALL be shown or spoken: only the number of points parsed from its reply is used, and a reply that cannot be parsed gives no result. It SHALL NOT be built until a provider serves the model and its reply format has been seen in the trial in `design.md`.

#### Scenario: Molmo points
- **WHEN** `molmo` is chosen and its reply points at 7 tablets
- **THEN** 7 full pockets are returned and no strip outline

#### Scenario: Reply that is not points
- **WHEN** Molmo's reply is a sentence, or its points cannot be parsed
- **THEN** no result is given and nothing from the reply is spoken

### Requirement: Second opinion on a count
When `POCKET_DETECTOR` names two detectors joined by `+` (such as `sam3+molmo`), the system SHALL ask both about the same frame and SHALL accept a count for that frame only when both give the same number of full pockets inside the strip outline, taking the outline from the one that gives it. If the numbers differ, or either detector gives no result, no count SHALL be accepted. The two-frame agreement and the full-pocket rule SHALL still apply.

#### Scenario: Both agree
- **WHEN** SAM 3 finds 6 pills on the strip and Molmo points at 6 inside its outline
- **THEN** 6 is the count for that frame

#### Scenario: They disagree
- **WHEN** SAM 3 finds 10 pills on the strip and Molmo points at 5
- **THEN** no count is accepted

#### Scenario: One has no answer
- **WHEN** one of the two detectors fails or returns nothing
- **THEN** no count is accepted
