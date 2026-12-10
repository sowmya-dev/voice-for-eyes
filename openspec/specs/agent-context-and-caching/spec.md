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

### Requirement: Tool list built once
The system SHALL build the tool list once and reuse it.

#### Scenario: Built once
- **WHEN** the tool list is asked for twice
- **THEN** both are the same list
