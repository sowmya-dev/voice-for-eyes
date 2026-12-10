# fewer-calls-core-flow Specification

## Purpose

Fewer service calls in the core flow, and a count of them per turn.

## Requirements

### Requirement: Calls and time per turn
The system SHALL log, for each turn, the calls made and the time waited per app-server route. Counts and times only, never text.

#### Scenario: Counts per route
- **WHEN** a turn makes two agent calls, one voice call and one label read
- **THEN** its log entry shows 2, 1 and 1 for those routes

#### Scenario: Time per route
- **WHEN** a turn ends
- **THEN** its log entry shows the milliseconds waited per route

#### Scenario: Turns do not mix
- **WHEN** a turn starts
- **THEN** its counts start at zero

### Requirement: Spoken replies reused
The system SHALL keep the audio of recent replies in server memory, by text, language and pace, play it again without a voice call, bound its size, and drop the longest-unused first. Failed replies SHALL NOT be kept.

#### Scenario: Same reply again
- **WHEN** the same text, language and pace is asked for twice
- **THEN** the voice service is called once

#### Scenario: Different pace or language
- **WHEN** the pace or language differs
- **THEN** the voice service is called again

#### Scenario: Size bound
- **WHEN** the kept audio passes its limit
- **THEN** the longest-unused reply is dropped first

#### Scenario: Failure not kept
- **WHEN** the voice service fails
- **THEN** nothing is kept for that reply
