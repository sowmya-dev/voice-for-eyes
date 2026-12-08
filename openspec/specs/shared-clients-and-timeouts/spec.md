# shared-clients-and-timeouts Specification

## Purpose

Cuts waiting time in the core flow by reusing connections, giving each kind of call a fitting time limit, and not doing more device reading than needed.

## Requirements

### Requirement: One client per service for the app's life
The system SHALL use one client per outside service (Sarvam, Google Cloud Vision, OpenRouter and the shared HTTP connection pool) for the whole life of the app. Each client SHALL be held by a singleton class, built on first use, closed when the app shuts down, and replaceable by a test double. The app SHALL still start with no keys, and a client SHALL NOT be built for a service whose key is not set.

#### Scenario: Calls share one client
- **WHEN** two requests call the same service one after the other
- **THEN** both use the same client and the second opens no new connection to that service

#### Scenario: Built on first use
- **WHEN** the app starts with no keys, or before the first call to a service
- **THEN** no client is built and start-up is no slower

#### Scenario: Closed at shutdown
- **WHEN** the app shuts down
- **THEN** every client that was built is closed and no connection is left open

#### Scenario: Replaced in a test
- **WHEN** a test installs a test double for a client, then restores the real one
- **THEN** calls use the double, and afterwards use a fresh real client

#### Scenario: Speech stream stays per session
- **WHEN** a browser opens a speech stream
- **THEN** the stream is opened through the shared Sarvam client, belongs to that session alone, and is closed with it

### Requirement: Label read time limit
The system SHALL give the language-model label read its own time limit, separate from the limit for understanding a question and wording a reply. The limit for deciding and wording SHALL stay at 4 seconds. A label read that runs out of time SHALL be recorded as a timeout, distinct from other failures, and the label read SHALL then fall back as it does today.

#### Scenario: Label read has its own limit
- **WHEN** the app sends a label read and a decide or word call to Sarvam
- **THEN** the label read is held to its own limit and the other two to 4 seconds

#### Scenario: Timeout is recorded
- **WHEN** a label read passes its limit
- **THEN** the Docker log has one line naming a label timeout and how long it waited

#### Scenario: Browser waits as long as the server
- **WHEN** the browser sends a label read to the agent
- **THEN** it waits longer than the server's label limit, and no longer than 4.5 seconds for a decide or word call

#### Scenario: Fallback unchanged
- **WHEN** a label read times out
- **THEN** the reply says the read was unavailable and the browser uses the rules for the text it already read

### Requirement: Device reading stops early
The system SHALL stop turning the picture on the device reader as soon as every missing name or expiry has been found at some turn and confirmed by a second copy at that turn. The system SHALL record how many turns each read used and how long it took. A reading found at the upright turn SHALL still read no other turn.

#### Scenario: Upright read is enough
- **WHEN** the upright copies give both name and expiry
- **THEN** no quarter turn is read

#### Scenario: A turn confirms what is missing
- **WHEN** one quarter turn shows the missing field and a second copy at that turn agrees
- **THEN** the remaining quarter turns are not read

#### Scenario: No turn confirms
- **WHEN** no quarter turn shows a confirmed missing field
- **THEN** all three quarter turns are read as before and the missing field stays missing

#### Scenario: Cost recorded
- **WHEN** a device read finishes
- **THEN** the log entry for it has the number of turns read and the time in milliseconds

### Requirement: Recheck of a service found down
The system SHALL, when a recheck interval is set, check again a service that was found down, at that interval, and use the service again once a check passes. With no interval set, the system SHALL NOT recheck, as agreed in `service-health-checks`. A service that is up SHALL NOT be rechecked.

#### Scenario: Off by default
- **WHEN** no recheck interval is set and a service is found down at start
- **THEN** it stays down until the container restarts

#### Scenario: Recheck round
- **WHEN** an interval is set and a service is down
- **THEN** that service alone is checked again once per interval, in the background, without holding up any request

#### Scenario: Recovered service is used again
- **WHEN** a recheck passes
- **THEN** the service is marked up, the Docker log says so, and the app uses it from the next request

#### Scenario: Still down
- **WHEN** a recheck fails
- **THEN** the service stays down and the log has one line for that round

#### Scenario: Stopped at shutdown
- **WHEN** the app shuts down while a recheck is waiting
- **THEN** the wait is cancelled and nothing is left running
