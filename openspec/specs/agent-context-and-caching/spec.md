# agent-context-and-caching Specification

## Purpose

Smaller, cache-friendly requests to the model.

## Requirements

### Requirement: Fixed part first and identical
The system SHALL put the parts of a model request that do not change (the system prompt and the tool list) first, byte-identical from call to call for the same language and mode, and the parts that change (state, history, the user's words, the draft) after them.

#### Scenario: Same prefix
- **WHEN** two decide requests differ only in what the user said
- **THEN** the system prompt and the tool list are identical in both

#### Scenario: Changing parts last
- **WHEN** a request is built
- **THEN** the history and the user's words come after every fixed part

### Requirement: Shorter history for wording
The system SHALL send the wording call at most the last 4 turns of the conversation. Deciding SHALL keep up to 12.

#### Scenario: Wording history
- **WHEN** the conversation has 12 turns and a reply is worded
- **THEN** the wording call carries 4 of them

#### Scenario: Deciding history
- **WHEN** the conversation has 12 turns and the user's words are decided
- **THEN** the decide call carries all 12

### Requirement: Tool list built once
The system SHALL build the tool list once and reuse it.

#### Scenario: Built once
- **WHEN** the tool list is asked for twice
- **THEN** both are the same list

### Requirement: Cloud history stays small
The system SHALL keep at most 4 earlier questions and answers per cloud task.

#### Scenario: Capped
- **WHEN** a sixth scene question is answered
- **THEN** only the last 4 pairs are kept
