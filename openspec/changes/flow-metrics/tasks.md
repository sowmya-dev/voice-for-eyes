# Tasks

One task per requirement. Spikes and review gates are in `design.md`, not here.

## 1. flow-metrics

- [x] 1.1 [Requirement: Call metric] Add `ms`, `outcome` and the error code to each service route's `flow=` line through one helper in `backend/app/config.py` and `metrics.py`, with tests. Verify: "Time and outcome on every call", "Error code on a failure", "No secrets in the line".
- [x] 1.2 [Requirement: Call cost] Report units from each provider adapter, add `backend/app/rates.json`, and put units, cost, currency and cost source on the line, with tests. Verify: "Cost from a rate", "Cost reported by the provider", "Unverified rate", "Cached voice costs nothing", "Service without a rate".
- [x] 1.3 [Requirement: Results per class] Log per-class counts from the strip check, and `label` fields found and missing and `count` entries from the browser, with tests. Verify: "Strip counts per class", "Label fields found and missing", "Count result logged".
- [x] 1.4 [Requirement: Log report] Write `scripts/log-report.py` with `LOG_REPORT_DIR` read from `.env`, with tests. Verify: "Directory from .env", "Directory chosen on the command line", "Per-flow table", "Empty log".
- [x] 1.5 [Requirement: Log sinks] Add the `LOG_SINKS` adapters (`docker`, `syslog`) in `backend/app/config.py`, with tests. Verify: "Docker by default", "Syslog added", "Unknown sink", "Sink failure".
