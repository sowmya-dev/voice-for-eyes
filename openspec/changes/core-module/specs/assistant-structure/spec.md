# Spec Delta

## MODIFIED Requirements

### Requirement: Assistant in separate modules
The system SHALL keep the assistant's pure answer-writing, its model calls, its label reading and its offers in modules of their own in the shared core, each under 600 lines, with behaviour unchanged.

#### Scenario: Behaviour unchanged
- **WHEN** the existing tests run after the split
- **THEN** they all pass without changes to what they expect

#### Scenario: Smaller modules
- **WHEN** the modules are counted
- **THEN** none is over 600 lines

### Requirement: Shared lists agree
The system SHALL hold each list of languages once on the server and once in the shared core, and tests in this repository SHALL fail when the server and the pinned core disagree on the languages, on the actions and topics, or on the core medical words.

#### Scenario: Languages
- **WHEN** a language is added on one side only
- **THEN** a test fails

#### Scenario: Actions and topics
- **WHEN** an action, topic or command differs between the model's tool list and the core
- **THEN** a test fails

#### Scenario: Medical words
- **WHEN** a core medical word is missing from the server's or the core's rule
- **THEN** a test fails
