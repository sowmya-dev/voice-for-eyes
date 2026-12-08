# assistant-structure Specification

## Purpose

Code that is easier to change, with behaviour unchanged.

## Requirements

### Requirement: Assistant in separate modules
The system SHALL keep the assistant's pure answer-writing, its model calls, its label reading and its offers in modules of their own, each under 600 lines, with behaviour unchanged.

#### Scenario: Behaviour unchanged
- **WHEN** the existing tests run after the split
- **THEN** they all pass without changes to what they expect

#### Scenario: Smaller modules
- **WHEN** the modules are counted
- **THEN** none is over 600 lines

### Requirement: App wiring in its own module
The system SHALL build the assistant's ports in a module of their own, with behaviour unchanged.

#### Scenario: Ports built elsewhere
- **WHEN** the app starts
- **THEN** `app.js` gets its ports from that module

### Requirement: Shared lists agree
The system SHALL hold each list of languages once per side, and tests SHALL fail when the browser and the server disagree on the languages, on the actions and topics, or on the core medical words.

#### Scenario: Languages
- **WHEN** a language is added on one side only
- **THEN** a test fails

#### Scenario: Actions and topics
- **WHEN** an action, topic or command differs between the model's tool list and the browser
- **THEN** a test fails

#### Scenario: Medical words
- **WHEN** a core medical word is missing from the server's or the browser's rule
- **THEN** a test fails

### Requirement: One text reader choice
The system SHALL make the text reader choice in one place.

#### Scenario: One choice
- **WHEN** the reader is chosen for a status report and for a read
- **THEN** both use the same function

### Requirement: Services as small classes
The system SHALL call Sarvam chat, Google Cloud Vision and OpenRouter through one small class each, on the shared HTTP client.

#### Scenario: Calls through the classes
- **WHEN** a service is called
- **THEN** the call goes through its class, and a test can replace the class's instance
