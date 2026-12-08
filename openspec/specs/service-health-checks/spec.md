# service-health-checks Specification

## Purpose

Checks that Roboflow, Google Cloud Vision and Sarvam work, logs the results, and lets the app skip a service that is down, without delaying start-up.

## Requirements

### Requirement: Service health checks
When the backend container starts, the system SHALL check Roboflow, Google Cloud Vision and Sarvam in the background, with the cheapest real call each service offers: Roboflow by checking its key, Google Cloud Vision by reading one tiny blank image, and Sarvam by identifying the language of one word. A service whose key is not set SHALL be reported as `not_set` without a call. Each result SHALL be `ok`, `down` with an error code, or `not_set`, and SHALL be logged to the Docker log with the service name, the result and the time it took, never with a key value. The app SHALL start and answer requests whether the checks pass, fail or are still running.

#### Scenario: Start-up not blocked
- **WHEN** the backend container starts and a service takes the whole timeout to answer
- **THEN** `/api/status` answers before that check finishes

#### Scenario: Checked once at start
- **WHEN** the container comes up with the default settings
- **THEN** each of the three services is checked once, and not again until the container restarts

#### Scenario: Key not set
- **WHEN** a service's key is not set
- **THEN** it is reported as `not_set` and no call is made to it

#### Scenario: Service working
- **WHEN** a check call succeeds within the timeout
- **THEN** the service is reported as `ok` and an info line with its name, result and duration is logged

#### Scenario: Service down
- **WHEN** a check call is refused, fails or takes longer than the timeout
- **THEN** the service is reported as `down` with an error code, a warning line is logged, and the app keeps running

#### Scenario: No key in the log
- **WHEN** any check result is logged
- **THEN** the line holds no key value and no URL that carries a key

### Requirement: Health check settings
The system SHALL read the health check policy and timeout from `.env`, each optional. `HEALTH_CHECK_POLICY` SHALL be `live` (a real call to each service), `keys` (only whether each key is set, no calls) or `off` (no checks; every service is used as today), defaulting to `live`. `HEALTH_CHECK_TIMEOUT_S` SHALL limit each call, defaulting to 10 seconds. No setting SHALL make the checks run more than once per container start. An invalid value SHALL fall back to its default and be logged once.

#### Scenario: Keys-only policy
- **WHEN** `HEALTH_CHECK_POLICY` is `keys`
- **THEN** no call is made, and each service is reported as `not_set` or `unchecked`

#### Scenario: Checks off
- **WHEN** `HEALTH_CHECK_POLICY` is `off`
- **THEN** no check runs and every service is used as it is today

#### Scenario: Invalid setting
- **WHEN** a health check setting has a value it does not accept
- **THEN** its default is used and a warning is logged once

### Requirement: App follows service health
`/api/status` SHALL report each service's latest health as `ok`, `down`, `not_set` or `unchecked`. A service found `down` SHALL be treated as not set up until the container restarts: with Google Cloud Vision down, labels SHALL be read on the device without first calling Google; with Roboflow down, the strip-detection fallback SHALL be off; with Sarvam down, voice input SHALL be reported unavailable, the conversation SHALL use the app's own rules, and replies SHALL use the on-device voice. A service that is `unchecked` SHALL be used as it is today. Settings SHALL list each of the three services as working, down, not set or not checked yet.

#### Scenario: Status reports health
- **WHEN** the browser asks `/api/status` after the checks have run
- **THEN** the answer holds each service's result and no key value

#### Scenario: Cloud Vision down
- **WHEN** Google Cloud Vision was found down and a label is read
- **THEN** the label is read on the device and no call is made to Google

#### Scenario: Roboflow down
- **WHEN** Roboflow was found down
- **THEN** the strip-detection fallback is off

#### Scenario: Sarvam down
- **WHEN** Sarvam was found down
- **THEN** voice input is reported unavailable, the conversation uses the app's own rules, and replies use the on-device voice

#### Scenario: Not checked yet
- **WHEN** a request arrives before a service's first check finishes
- **THEN** the service is used as it is today

#### Scenario: Health in Settings
- **WHEN** the user opens Settings
- **THEN** Roboflow, Google Cloud Vision and Sarvam are each listed as working, down, not set or not checked yet
