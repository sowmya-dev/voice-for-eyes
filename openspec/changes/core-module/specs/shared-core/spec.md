# Spec Delta

## Purpose
One copy of the product logic (safety, label reading, expiry, conversation and reply text) that the web, iOS and Android apps consume by version.

## ADDED Requirements

### Requirement: Core logic in its own repository
The system SHALL keep the product logic, its screen text and the rules that combine camera readings in the `VoAI-core` repository, with its own tests, and SHALL behave as it did before the move.

#### Scenario: Tests pass alone
- **WHEN** the tests are run in a fresh copy of `VoAI-core`
- **THEN** they all pass without this repository

#### Scenario: Behaviour unchanged by the move
- **WHEN** the moved tests run in `VoAI-core`
- **THEN** they pass without changes to what they expect

#### Scenario: Camera readings combined in the core
- **WHEN** frames disagree about a pill count or a label field
- **THEN** the core's rules decide the result, whichever app captured the frames

### Requirement: Core runs without a browser
The core SHALL use only the JavaScript language and its built-in internationalisation, and SHALL reach the camera, speech, network, timers and screen only through what the host app supplies.

#### Scenario: No browser APIs
- **WHEN** core code refers to a browser-only name such as `window`, `document` or `fetch`
- **THEN** a test fails

#### Scenario: Runs in JavaScriptCore
- **WHEN** the released script is loaded in JavaScriptCore with stand-in host functions and asked about expiry
- **THEN** it speaks the expiry and gives the screen to show

#### Scenario: Every language in one file
- **WHEN** the released script is loaded with no other file and no network
- **THEN** reply text is available in every supported language

### Requirement: Versioned releases
`VoAI-core` SHALL publish each version as a release that holds a package for the web app and a single script for mobile apps, and a released version SHALL NOT change.

#### Scenario: Tagged release
- **WHEN** a version tag is pushed and the tests pass
- **THEN** a release with both files is published

#### Scenario: Failing tests
- **WHEN** a version tag is pushed and a test fails
- **THEN** no release is published

#### Scenario: Reused by another client
- **WHEN** a new client has only a release's files and its instructions
- **THEN** it can load the core, supply the host functions and get a spoken answer

### Requirement: Documented host contract
`VoAI-core` SHALL document every function a host app must supply and the shapes of the data passed through them.

#### Scenario: Every host function listed
- **WHEN** the core calls a host function that the document does not list
- **THEN** a test fails

#### Scenario: Stand-in host available
- **WHEN** an app or test needs a host without a camera or network
- **THEN** the package provides stand-in host functions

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
