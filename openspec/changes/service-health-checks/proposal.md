# Proposal: service-health-checks

## Why
The app depends on Roboflow, Google Cloud Vision and Sarvam. A wrong key or an outage today shows up only when a user is waiting for an answer. The team needs to know at start-up whether each service works, and the app should stop waiting on a service that is down, without any of this holding up the app.

## What Changes
- Check Roboflow, Google Cloud Vision and Sarvam with one cheap real call each, in the background, once when the container comes up.
- Log each result to the Docker log.
- Set the check policy and the timeout in `.env`. The checks never repeat while the container runs.
- Report each service's health to the app, which skips a service that is down as if it were not set up, and lists each service's state in Settings.

## Capabilities

### New Capabilities
- `service-health-checks`: see [`specs/service-health-checks/spec.md`](specs/service-health-checks/spec.md).

### Modified Capabilities
None.

## Impact
Builds on `platform-and-privacy` (engines behind adapters, Docker without keys, logging) and `voice-interaction`. Those requirements already say what the app does when a service cannot be used; this change adds "found down by a health check" as one such case. These requirements come from a user decision on 2026-11-29, not from the problem statement. See [`openspec/traceability.md`](../../traceability.md).
