## ADDED Requirements

### Requirement: Voices are told apart
When an app asks, the server SHALL label each finished sentence with the voice that spoke it, giving one voice the same label for as long as the app uses the same id. It SHALL give no label when it cannot judge, and SHALL judge a long sentence from its start. The API contract SHALL describe this.

#### Scenario: Same voice
- **WHEN** one person says two sentences
- **THEN** both carry the same label

#### Scenario: Another voice
- **WHEN** a second person speaks
- **THEN** their sentence carries a different label

#### Scenario: Too short
- **WHEN** a sentence lasts under 1.5 seconds
- **THEN** it carries no label

#### Scenario: Long sentence
- **WHEN** a sentence lasts 20 seconds
- **THEN** it is labelled from its first 5 seconds

#### Scenario: After a reconnect
- **WHEN** the stream reconnects with the same id and the same person speaks
- **THEN** the label is the same as before

#### Scenario: Not asked for
- **WHEN** an app opens the stream without an id
- **THEN** the sentences are as before and no voice is examined

#### Scenario: Contract
- **WHEN** an app developer reads the contract
- **THEN** it describes the id and the label

### Requirement: The web app tells speakers apart
The web app SHALL open its speech stream with a random id of its own for each page load, and SHALL hand each label to the product logic with the sentence.

#### Scenario: One id for the page
- **WHEN** the stream reconnects
- **THEN** it carries the same id, and a newly opened page carries another

#### Scenario: Label passed on
- **WHEN** a sentence arrives with a label
- **THEN** the product logic receives it with the sentence

### Requirement: Voices stay in memory
The server SHALL keep voice signatures in memory only, at most four for each id, SHALL drop them after ten idle minutes, and SHALL neither write nor log them or the audio. The id the app sends SHALL be left out of the server's logs.

#### Scenario: Nothing written
- **WHEN** sentences have been labelled
- **THEN** no voice signature or audio is on disk or in a log

#### Scenario: Id not logged
- **WHEN** a stream opens with an id
- **THEN** no log line carries it

#### Scenario: Dropped when idle
- **WHEN** an id has been idle for ten minutes
- **THEN** its voices are forgotten

#### Scenario: Bounded
- **WHEN** a fifth voice speaks, or more than 100 ids are in use
- **THEN** the fifth voice gets no label, and the oldest id is forgotten

### Requirement: Labelling never holds speech up
The server SHALL send the transcript without a label when labelling fails, takes over half a second or has no model.

#### Scenario: Matching fails
- **WHEN** the voice model raises an error
- **THEN** the sentence is sent as it came

#### Scenario: Matching slow
- **WHEN** matching takes over half a second
- **THEN** the sentence is sent without a label

#### Scenario: Odd input
- **WHEN** a timestamp makes no sense or a frame holds half a sample
- **THEN** speech goes on, and at most that sentence has no label

#### Scenario: No model
- **WHEN** the model file is missing
- **THEN** speech works as before
