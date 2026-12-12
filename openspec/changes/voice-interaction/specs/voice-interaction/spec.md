# Spec Delta

## Purpose
Lets a blind user run the whole assistant by voice, from opening the app to interrupting an answer.

## ADDED Requirements

### Requirement: Automatic start
The system SHALL start the camera and listening automatically when the app is opened. If the browser requires a user action first, a single tap anywhere on the screen SHALL start both. Browser permission prompts are allowed.

#### Scenario: App opens
- **WHEN** the user opens the app and the browser allows capture and sound without a user action
- **THEN** the camera and listening start with no further action

#### Scenario: Browser needs a user action
- **WHEN** the browser blocks capture or sound until the user acts
- **THEN** one tap anywhere on the screen starts the camera and listening

### Requirement: Continuous listening and mute
The system SHALL listen continuously without a wake word, detect where each utterance starts and ends, and provide a mute control.

#### Scenario: Question without a wake word
- **WHEN** the user asks a question without saying a wake word
- **THEN** the system processes the utterance once it ends

#### Scenario: Muted
- **WHEN** the user has muted the system
- **THEN** speech from the user is not processed

### Requirement: Interruption
The system SHALL allow the user to interrupt at any time. It SHALL not stop its speech merely because someone starts talking: each finished sentence goes to the product logic, which fades the speech out at once for "stop", an emergency or a command, and otherwise finishes the answer and takes the question next. A playback that never reports its end SHALL not hold back what comes next.

#### Scenario: Stop while speaking
- **WHEN** the user says "stop" while an answer is being spoken
- **THEN** the speech fades out once the word has been heard

#### Scenario: Playback never ends
- **WHEN** the phone does not report that a spoken answer has ended
- **THEN** the app stops waiting after a time based on the sentence's length and goes on

#### Scenario: Question while speaking
- **WHEN** someone asks another question while an answer is being spoken
- **THEN** the answer is finished and the question is answered next

### Requirement: Uninterrupted capture
The system SHALL keep the camera preview and listening running while it processes and speaks.

#### Scenario: While speaking
- **WHEN** the system is processing or speaking
- **THEN** the camera preview and listening remain active

### Requirement: Accessible camera interface
The system SHALL provide an accessibility-first camera interface with a torch control where the browser and device support it.

#### Scenario: Torch
- **WHEN** the user turns on the torch and the browser and device support it
- **THEN** the torch lights while the camera preview continues

#### Scenario: Torch not supported
- **WHEN** the browser or device does not support the torch
- **THEN** the app says the torch is unavailable and the camera preview continues
