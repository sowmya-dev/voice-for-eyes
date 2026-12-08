# Proposal: log-streams

## Why
One Docker log mixes the status polls and health checks with the core flow's service calls and the browser's entries. Finding one call means reading every line, and a call's `http` line and its `flow=` line have nothing that ties them together.

## What Changes
- Every log line belongs to one of three streams, shown at the start of the line: `flow` (service calls), `app` (the browser's entries) and `system` (status polls, health checks, start-up and settings warnings).
- Every call has a name and number, such as `speak#12` or `find-pockets#13`, on all of its lines.
- A remote syslog gets each stream under its own tag, and the report script writes one file per stream.

Not in this change: turning a stream off, and linking a browser entry to the server calls of its turn.

## Capabilities

### New Capabilities
- `log-streams`: see [`specs/log-streams/spec.md`](specs/log-streams/spec.md).

### Modified Capabilities
None. It adds to `flow-metrics` (same PR line format and the report), and the message of each line is unchanged, so `platform-and-privacy: Logging` still holds.

## Impact
`backend/app` (`config`, `main`, `logs`, `health`, `speech`, `agent`), `scripts/log-report.py`, `.env.example`. From a user request on 2026-12-07. See [`openspec/traceability.md`](../../traceability.md).
