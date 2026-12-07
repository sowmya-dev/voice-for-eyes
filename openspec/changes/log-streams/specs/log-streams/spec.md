## ADDED Requirements

### Requirement: Log streams
Every backend log line SHALL start, after its time and level, with its stream in brackets: `[flow]` for service calls and their `http` lines (speech, voice, cloud, agent, text reading, strip detection), `[app]` for the browser's entries, and `[system]` for everything else: `/api/status`, `/api/cloud/status`, `/api/log` request lines, health checks, start-up and settings warnings.

#### Scenario: Service call in the flow stream
- **WHEN** the browser calls `/api/tts`
- **THEN** its `http` line and its `flow=tts` line both start with `[flow]`

#### Scenario: Status poll in the system stream
- **WHEN** the browser polls `/api/status`
- **THEN** the line starts with `[system]`, and no `[flow]` line is written

#### Scenario: Browser entry in the app stream
- **WHEN** the browser sends a `label` entry to `/api/log`
- **THEN** the entry's line starts with `[app]`

#### Scenario: Health check in the system stream
- **WHEN** a health check finishes
- **THEN** its line starts with `[system]`

### Requirement: Call names
Every line SHALL carry the name of the call that wrote it, after its stream: `<name>#<number>`, the number rising for each call since the server started. The `http` line and the `flow=` line of one call SHALL share it. The names: `listen`, `speak`, `understand`, `wording`, `label-model` (the agent's three modes), `ask-cloud`, `read-text`, `find-pockets`, `status`, `browser-log` and `health-<service>`. A browser entry is named for its stage, with its turn: `label@turn3`. A line with no call shows `-`.

#### Scenario: Both lines of a call share its name
- **WHEN** `/api/tts` is called
- **THEN** its `http` line and its `flow=tts` line show the same `speak#<number>`

#### Scenario: Agent modes
- **WHEN** `/api/agent` is called in `decide`, `word` and `label` mode
- **THEN** the lines are named `understand`, `wording` and `label-model`

#### Scenario: Browser entry named for its turn
- **WHEN** a `count` entry for turn 3 arrives
- **THEN** its line is named `count@turn3`

#### Scenario: Numbers rise
- **WHEN** two calls arrive one after the other
- **THEN** the second number is higher

### Requirement: Streams in sinks and report
A syslog sink SHALL tag each line `voai-flow`, `voai-app` or `voai-system`. `scripts/log-report.py` SHALL also write `app.jsonl` (the browser's entries) and `system.log` (system lines) next to `raw.jsonl` (the service calls), and each record in `raw.jsonl` SHALL hold its `stream` and `call`.

#### Scenario: Syslog tag per stream
- **WHEN** a `[flow]` line goes to syslog
- **THEN** it is tagged `voai-flow`

#### Scenario: One file per stream
- **WHEN** the report runs on a log with all three streams
- **THEN** `raw.jsonl` holds only service calls, `app.jsonl` the browser's entries and `system.log` the system lines

#### Scenario: Older lines still read
- **WHEN** the report reads a log from before this change
- **THEN** its `flow=` lines are in `raw.jsonl` with no `stream` or `call`
