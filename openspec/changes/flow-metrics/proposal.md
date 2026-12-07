# Proposal: flow-metrics

## Why
Each service route logs its own `flow=` line with different fields. None has the time taken or the cost, errors are not named the same way, the per-class results of a count or a label read are not logged for the browser flows, and the Docker log is lost when the containers are removed. Finding what went wrong in a flow means reading code.

## What Changes
- Every service call writes time taken, outcome and error code on its existing `flow=` line.
- Each call also logs the units its provider bills and its cost: the provider's own figure when it sends one, else from a rate table.
- A strip check logs its counts per class; the browser logs which label fields were found and the result of a count.
- A report script saves a per-flow summary and the raw lines to a directory set in `.env`.
- Log lines can also go to a remote syslog, chosen in `.env`; off by default.

Not in this change: recall, F1, accuracy and a confusion matrix. They need labelled examples; the per-class results above are logged instead.

## Capabilities

### New Capabilities
- `flow-metrics`: see [`specs/flow-metrics/spec.md`](specs/flow-metrics/spec.md).

### Modified Capabilities
None. The existing `fewer-calls-core-flow: Calls and time per turn` and `platform-and-privacy: Logging` are unchanged; the new fields sit on lines they already allow (decision 13: text is logged, images, audio and keys never).

## Impact
`backend/app` (`config`, `agent`, `cloud`, `tts`, `ocr`, `speech`, `strips`, new `metrics.py` and `rates.json`), `web/js/core` (`label-session`, `assistant`), a new `scripts/log-report.py`, `.env.example`. From a user request on 2026-12-07. See [`openspec/traceability.md`](../../traceability.md).
