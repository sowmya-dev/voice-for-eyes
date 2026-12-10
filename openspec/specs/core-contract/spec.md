# core-contract Specification

## Purpose

What this repository relies on from VoAI-core, where the product behaviour is specified and which release the web app uses.

## Requirements

### Requirement: Web app uses a pinned release
The web app SHALL take the product logic from one pinned `VoAI-core` release and SHALL keep no copy of its own.

#### Scenario: Web unchanged
- **WHEN** the web tests and the Docker build run against the pinned release
- **THEN** they pass and the first load stays within its size budget

#### Scenario: Hands-on check
- **WHEN** the built app is run and a person reads a strip, asks its expiry, counts pills and switches language
- **THEN** each works as it did before the move

#### Scenario: One copy
- **WHEN** this repository is searched for the moved modules
- **THEN** none is found

#### Scenario: Version is explicit
- **WHEN** `VoAI-core` publishes a newer release
- **THEN** the web app keeps its version until it is changed here
