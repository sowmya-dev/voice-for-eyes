# conversational-agent Specification

## Purpose

Lets the user talk to the app like to a person, while medicine facts and safety stay with the label and the rules.

## Requirements

### Requirement: Actions offered to the model
The server SHALL offer the model only the actions and values listed in the API contract, and SHALL return an action only when its name and values are among them. Anything else SHALL be answered with the error `bad_action`.

#### Scenario: Only listed actions offered
- **WHEN** the model is asked to understand an utterance
- **THEN** its tool list holds the actions of the contract and no other

#### Scenario: Unknown action refused
- **WHEN** the model calls an action or a value that does not exist
- **THEN** the server answers `bad_action`

### Requirement: Small talk answered like a person
The server SHALL instruct the model to answer acknowledgements, greetings, thanks, "how are you", "who are you" and goodbyes briefly and casually in the session language, to ask only a short, direct question when it needs an answer, and never to state a medicine fact or give medical advice.

#### Scenario: Instructed to talk casually
- **WHEN** the server asks the model to understand "hello, how are you?"
- **THEN** the instruction asks for a short, casual reply in the session language

#### Scenario: No medicine facts of its own
- **WHEN** the same instruction is read
- **THEN** it forbids stating names, dates, doses, counts, ingredients or uses, and giving medical advice

### Requirement: Conversation switch
The conversation agent SHALL be switched with `CONVERSATION=sarvam` or `rules`, defaulting to `sarvam` when the Sarvam key is set. When it is off or the model does not reply within its time limit, the server SHALL answer with an error code and keep running.

#### Scenario: No key
- **WHEN** no Sarvam key is set
- **THEN** the server reports the conversation as `rules` and calls no model

#### Scenario: Switched off
- **WHEN** `CONVERSATION=rules` is set
- **THEN** the model is never called

#### Scenario: Reply too slow
- **WHEN** the model does not reply in time
- **THEN** the server answers with an error code and no reply text

### Requirement: What goes to Sarvam
For a conversation request, the server SHALL send Sarvam only the fields the API contract lists for it, with no more than 12 turns of history, and SHALL send no picture. When asking the model to understand an utterance, it SHALL send the labels of the entries read and no value of theirs.

#### Scenario: No picture
- **WHEN** the model is asked to understand an utterance or word a reply
- **THEN** the request carries no image

#### Scenario: No label fields for understanding
- **WHEN** a request to understand an utterance carries entry labels and entry values
- **THEN** Sarvam receives the labels and none of the values
