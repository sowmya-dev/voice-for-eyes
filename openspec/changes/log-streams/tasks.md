# Tasks

One task per requirement. Spikes and review gates are in `design.md`, not here.

## 1. log-streams

- [ ] 1.1 [Requirement: Log streams] Add the `voai.flow`, `voai.app` and `voai.system` loggers, the stream in the line format, and route each line to its stream, with tests. Verify: "Service call in the flow stream", "Status poll in the system stream", "Browser entry in the app stream", "Health check in the system stream".
- [ ] 1.2 [Requirement: Call names] Name and number each call in the request middleware, the agent route, the speech stream, the health checks and the browser entries, with tests. Verify: "Both lines of a call share its name", "Agent modes", "Browser entry named for its turn", "Numbers rise".
- [ ] 1.3 [Requirement: Streams in sinks and report] Tag syslog lines by stream and write `app.jsonl` and `system.log` from `scripts/log-report.py`, with tests. Verify: "Syslog tag per stream", "One file per stream", "Older lines still read".
