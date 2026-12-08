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

### Requirement: Missing key banner
When one of these steps runs and its key is not set, the app SHALL show a banner that slides down from the top of the screen saying "Key not set to perform {operation}", in the current language, and SHALL hide it 5 seconds later:

| Step | Operation named | Key |
|---|---|---|
| The user taps the microphone to speak | voice input | Sarvam |
| A request is understood | understanding your question | Sarvam |
| A reply is spoken | spoken replies | Sarvam |
| A label is read | label reading | Google Cloud Vision |
| The user asks for a count | tablet counting | Roboflow, or OpenRouter when `POCKET_DETECTOR` is `vlm` |
| The user asks what is around them | describing surroundings | OpenRouter |
| The user asks a general question | general questions | OpenRouter |

Each step SHALL then go on as it does without the key today. Steps that run while a banner is shown SHALL be added to it, each named once, and the 5 seconds SHALL start again. The banner SHALL be announced by screen readers as a polite status. It SHALL NOT be spoken by the app's voice, take focus or block the screen. When the device asks for reduced motion, it SHALL appear and disappear without sliding. No banner is shown for a step whose key is set.

#### Scenario: Label read without the Vision key
- **WHEN** the user asks about a label and the Google Cloud Vision key is not set
- **THEN** the banner says "Key not set to perform label reading" for 5 seconds and the label is read on the device

#### Scenario: Count without the Roboflow key
- **WHEN** the user asks how many tablets are left and the Roboflow key is not set
- **THEN** the banner names tablet counting and the app answers as it does today when it cannot count

#### Scenario: Count with the vision model and no OpenRouter key
- **WHEN** `POCKET_DETECTOR` is `vlm`, the user asks how many tablets are left and the OpenRouter key is not set
- **THEN** the banner names tablet counting and the app answers as it does today when it cannot count

#### Scenario: Surroundings without the cloud key
- **WHEN** the user asks what is around them and the OpenRouter key is not set
- **THEN** the banner names describing surroundings and the offline surroundings sentence is spoken

#### Scenario: General question without the cloud key
- **WHEN** the user asks a general question and the OpenRouter key is not set
- **THEN** the banner names general questions and the offline sentence is spoken

#### Scenario: Microphone without the speech key
- **WHEN** the user taps the microphone and the Sarvam key is not set
- **THEN** the banner names voice input and the default question is asked, as today

#### Scenario: Request without the speech key
- **WHEN** a request is answered and the Sarvam key is not set
- **THEN** the banner names understanding your question and spoken replies, and the answer uses the keyword rules and the browser's voice

#### Scenario: Several steps in one request
- **WHEN** a label question is answered with no keys set
- **THEN** one banner names understanding your question, label reading and spoken replies

#### Scenario: Step while the banner shows
- **WHEN** a step without its key runs while the banner is shown
- **THEN** its operation is added once and the banner stays for 5 seconds from that moment

#### Scenario: All keys set
- **WHEN** every step in a request has its key
- **THEN** no banner is shown

#### Scenario: Screen reader
- **WHEN** the banner is shown
- **THEN** screen readers announce it as a polite status, the app's voice does not say it, and focus does not move

#### Scenario: Reduced motion
- **WHEN** the device asks for reduced motion
- **THEN** the banner appears and disappears without sliding

#### Scenario: Other language
- **WHEN** the current language is Hindi and a step runs without its key
- **THEN** the banner text and the operation names are in Hindi
