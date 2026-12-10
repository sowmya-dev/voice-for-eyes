# Spec Delta

## ADDED Requirements

### Requirement: Core behaviour is specified in the core
Behaviour that `VoAI-core` carries out SHALL be specified in `VoAI-core` and nowhere else. This repository SHALL keep a contract that says what it relies on, and a note that says which repository a new feature is developed in.

#### Scenario: One place
- **WHEN** a requirement name is searched for in both repositories
- **THEN** it is found in only one

#### Scenario: No core behaviour here
- **WHEN** this repository's requirements are read
- **THEN** none of them describes what the assistant understands, decides, remembers or says

#### Scenario: Contract points to the core
- **WHEN** someone needs a behaviour of the core from this repository
- **THEN** `docs/api/core-contract.md` says where it is specified and how to change it

#### Scenario: Where to start a feature
- **WHEN** someone has a new feature to build
- **THEN** `docs/where-to-work.md` says which repository to start in
