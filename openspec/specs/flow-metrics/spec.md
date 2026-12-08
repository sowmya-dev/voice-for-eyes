# flow-metrics Specification

## Purpose

TBD - created by archiving change flow-metrics. Update Purpose after archive.

## Requirements

### Requirement: Call metric
Every backend service call (speech to text, conversation model, cloud model, voice, text reading, strip detection) SHALL write one `flow=` line that includes `ms` (the time taken), `outcome` (`ok`, or `error` when the call returned an `error` code) and that `error` code. The line keeps the context and response text it already logs, and never holds an image, audio or a key.

#### Scenario: Time and outcome on every call
- **WHEN** any service call finishes
- **THEN** its line has `ms` and `outcome`

#### Scenario: Error code on a failure
- **WHEN** a call returns the error `rate_limited`
- **THEN** its line says `outcome` error and `error` rate_limited

#### Scenario: No secrets in the line
- **WHEN** a call carries an image and uses a key
- **THEN** its line holds the image size, not the image, and no key

### Requirement: Call cost
Each call line SHALL carry the units its provider bills (`tokens_in`, `tokens_out`, `characters`, `seconds`, `images`) and `cost`, `currency` and `cost_source`: `reported` (the provider sent the cost), `rate` (from `backend/app/rates.json`, each rate with unit, price, currency, source and check date), `rate_unverified`, or `none`. A cached voice reply SHALL cost nothing.

#### Scenario: Cost from a rate
- **WHEN** a voice reply of 500 characters is made with Sarvam
- **THEN** the line has `characters` 500 and a cost worked out from the rate, with `cost_source` rate

#### Scenario: Cost reported by the provider
- **WHEN** OpenRouter's reply carries a cost
- **THEN** the line uses that cost and `cost_source` is reported

#### Scenario: Unverified rate
- **WHEN** a rate is marked unverified
- **THEN** `cost_source` is rate_unverified

#### Scenario: Cached voice costs nothing
- **WHEN** a voice reply is served from the cache
- **THEN** the line has no units and no cost

#### Scenario: Service without a rate
- **WHEN** a call has units but no rate exists for its service
- **THEN** the line has the units and `cost_source` none

### Requirement: Results per class
A strip check SHALL log its counts per class (`full`, `empty` and `count`). The browser SHALL log, for each label read, which fields were found and which were not, and for each count its result (`count`, `empty` and `strips`).

#### Scenario: Strip counts per class
- **WHEN** a strip check finds 4 full and 6 empty pockets
- **THEN** its line says full 4 and empty 6

#### Scenario: Label fields found and missing
- **WHEN** a label read finds the name and the expiry but no batch
- **THEN** its entry lists the name and expiry as found and the batch as missing

#### Scenario: Count result logged
- **WHEN** a count gives 4 with 6 used pockets
- **THEN** a `count` entry says count 4, empty 6 and the strips seen

### Requirement: Log report
`scripts/log-report.py` SHALL read the backend log (from `docker compose logs backend` or a file) and write `raw.jsonl` and `report.md` to `<directory>/<date>/`, where the directory is `--dir` or `LOG_REPORT_DIR` from `.env`, never fixed in the script. The report SHALL show, per flow, the calls, share ok, median and 95th percentile `ms`, errors by code, units and cost per currency, and the per-class results.

#### Scenario: Directory from .env
- **WHEN** `.env` sets `LOG_REPORT_DIR=~/logs` and the script runs without `--dir`
- **THEN** the files are written under the expanded `~/logs/<date>/`

#### Scenario: Directory chosen on the command line
- **WHEN** `--dir` is given
- **THEN** it is used instead of `.env`

#### Scenario: Per-flow table
- **WHEN** the log has 3 tts calls, one of them an error
- **THEN** the report row for tts says 3 calls, 67 percent ok, and the error code

#### Scenario: Empty log
- **WHEN** the log has no metric lines
- **THEN** the script writes a report that says so, and exits without an error

### Requirement: Log sinks
`LOG_SINKS` SHALL name where log lines go, comma separated, default `docker`. `syslog` SHALL also send them to `LOG_SYSLOG_ADDRESS` (`host:port`, UDP, port 514 when omitted). A name that is not known SHALL be ignored with one warning. A sink that cannot be built or fails SHALL never fail a call.

#### Scenario: Docker by default
- **WHEN** `LOG_SINKS` is not set
- **THEN** lines go to the Docker log only

#### Scenario: Syslog added
- **WHEN** `LOG_SINKS` is `docker,syslog` and `LOG_SYSLOG_ADDRESS` is `10.0.0.5:514`
- **THEN** each line also goes to that address

#### Scenario: Unknown sink
- **WHEN** `LOG_SINKS` is `docker,carrier`
- **THEN** lines still go to Docker and one warning names `carrier`

#### Scenario: Sink failure
- **WHEN** the syslog address cannot be used
- **THEN** a warning is logged and every call still works
