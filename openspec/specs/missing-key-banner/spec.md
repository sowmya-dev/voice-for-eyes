# missing-key-banner Specification

## Purpose

TBD - created by archiving change missing-key-banner. Update Purpose after archive.

## Requirements

### Requirement: Key status
The app status sent to the browser SHALL say, for each of the four service keys (Sarvam, Google Cloud Vision, Roboflow and OpenRouter), whether it is set. It SHALL also say which of those keys tablet counting needs (`countKey`): Roboflow's, or OpenRouter's when the `vlm` detector is chosen. It SHALL hold no key value. When the app server cannot be reached, the browser SHALL treat every key as unknown, not as missing.

#### Scenario: No keys
- **WHEN** the app runs with no `.env` file
- **THEN** the status says that none of the four keys is set

#### Scenario: Key set, value hidden
- **WHEN** the Sarvam key is set
- **THEN** the status says the Sarvam key is set and contains no key value

#### Scenario: Count key follows the detector
- **WHEN** `POCKET_DETECTOR` is `vlm`, and then when it is not set
- **THEN** the status names `openrouter` as the key tablet counting needs, and then `roboflow`

#### Scenario: Server unreachable
- **WHEN** the browser cannot reach the app server
- **THEN** no key is treated as missing and no banner is shown for it

### Requirement: Key banner on screen
The web app SHALL draw the banner the shared core asks for as a bar that slides down from the top of the screen, announced by screen readers as a polite status. It SHALL NOT be spoken by the app's voice, take focus or block the screen. When the device asks for reduced motion, it SHALL appear and disappear without sliding.

#### Scenario: Screen reader
- **WHEN** the banner is shown
- **THEN** screen readers announce it as a polite status, the app's voice does not say it, and focus does not move

#### Scenario: Reduced motion
- **WHEN** the device asks for reduced motion
- **THEN** the banner appears and disappears without sliding
