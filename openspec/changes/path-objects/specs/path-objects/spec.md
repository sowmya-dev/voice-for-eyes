## ADDED Requirements

### Requirement: Objects in a photo of the path
The server SHALL answer `POST /api/path` with the objects Google Cloud Vision finds in the photo: each object's name, its score and its box as fractions of the image, with scores of 0.5 or more only, at most 20, highest score first. The route SHALL be in the API contract.

#### Scenario: Chairs found
- **WHEN** a photo with two chairs and a table is sent
- **THEN** the reply lists them with names "Chair", "Chair" and "Table", scores of 0.5 or more, and boxes between 0 and 1

#### Scenario: Nothing found
- **WHEN** Cloud Vision finds no object with a score of 0.5 or more
- **THEN** the reply is an empty list of objects

#### Scenario: Low scores dropped
- **WHEN** Cloud Vision returns an object with a score of 0.3
- **THEN** it is not in the reply

#### Scenario: In the contract
- **WHEN** the contract test compares the routes with `docs/api/contract.md`
- **THEN** `POST /api/path` is in both, and its documented example gets a documented reply

### Requirement: Path check failures
The route SHALL answer with an error code from the contract instead of failing: `key_not_set` with no Cloud Vision key, `off` when switched off, `down` when Cloud Vision failed its health check, `unavailable` when Cloud Vision fails or takes more than 3 seconds, and `too_large` for a photo over 1,000,000 characters.

#### Scenario: No key
- **WHEN** the server has no Cloud Vision key
- **THEN** the reply is `{ "error": "key_not_set" }` and Cloud Vision is not called

#### Scenario: Switched off
- **WHEN** `PATH_CHECK=off` is set
- **THEN** the reply is `{ "error": "off" }`

#### Scenario: Service down
- **WHEN** the last health check found Cloud Vision down
- **THEN** the reply is `{ "error": "down" }` and Cloud Vision is not called

#### Scenario: Slow or failing
- **WHEN** Cloud Vision answers with an error or takes more than 3 seconds
- **THEN** the reply is `{ "error": "unavailable" }` within 3.5 seconds

#### Scenario: Photo too large
- **WHEN** the photo is over 1,000,000 characters
- **THEN** the reply is `{ "error": "too_large" }` and Cloud Vision is not called

### Requirement: Path check spending limits
The route SHALL allow at most 40 calls a minute and `PATH_CALLS_PER_DAY` calls a day (default 2,000), counted apart from every other route, and SHALL answer `rate_limited` beyond them.

#### Scenario: Per minute
- **WHEN** a 41st call comes within one minute
- **THEN** the reply is `{ "error": "rate_limited" }` and Cloud Vision is not called

#### Scenario: Per day
- **WHEN** the day's calls have reached `PATH_CALLS_PER_DAY`
- **THEN** the reply is `{ "error": "rate_limited" }` until the next day (UTC)

#### Scenario: Other routes unaffected
- **WHEN** path calls have reached their limits
- **THEN** `/api/ocr`, `/api/cloud` and every other route answer as they would have

### Requirement: Path check log
Each call SHALL be logged on the service-call stream with its time, outcome, object names and scores, photo size and cost, and the photo itself SHALL never be stored or logged.

#### Scenario: Logged
- **WHEN** a path check finds a chair
- **THEN** one service-call log line has the time, `Chair` with its score, the photo's size in bytes and the cost of one image at the object-localization rate

#### Scenario: Photo kept out
- **WHEN** any path check is logged, succeeds or fails
- **THEN** no log line, file or report holds the photo's content

### Requirement: Existing routes unchanged
Adding the path check SHALL leave every existing route, its replies, its limits and its use of Cloud Vision exactly as before.

#### Scenario: Existing tests
- **WHEN** the backend's existing tests run, with no edits to them
- **THEN** they all pass

#### Scenario: Label reading
- **WHEN** a label is read with Cloud Vision after path checks have been made
- **THEN** it uses the same client, timeout and limit as before, and its reply is unchanged
