# Proposal: shared-clients-and-timeouts

## Why
GitHub issue #5, section 3 (Performance, engineering). Every call to Sarvam, Google Cloud Vision or OpenRouter builds a new client, so each call opens a new TLS connection before it can send anything. That time is added to a wait the user already feels (a spoken reply waits 1 to 4 seconds for its audio, a label read takes 10 to 20 seconds). Three smaller problems sit next to it: a label read shares a 4-second limit with short replies, the device reader may read the same picture at four rotations when fewer would do, and a service found down stays down until the container restarts. Issue #11 owns the end-to-end measurement and target; this change is the engineering that reduces the time.

## What Changes
- One client per outside service for the life of the app, each held by a singleton class, closed at shutdown and replaceable in tests.
- A time limit for label reads of their own, apart from the 4-second limit for deciding and wording replies, with timeouts recorded as such.
- The device reader stops turning the picture as soon as the missing fields are found and confirmed, and records what each read cost.
- An optional recheck of a service that was found down. Off by default, so the agreed "check once per start" behaviour stays unless it is switched on.

No change for the user except speed. Expiry and dosage still come only from the printed label.

## Capabilities

### New Capabilities
- `shared-clients-and-timeouts`: see [`specs/shared-clients-and-timeouts/spec.md`](specs/shared-clients-and-timeouts/spec.md).

### Modified Capabilities
None.

## Impact
Touches `backend/app/` (`agent.py`, `ocr.py`, `cloud.py`, `tts.py`, `speech.py`, `health.py`, `main.py`) and `web/js/io/vision.js`. It builds on `platform-and-privacy` (logging, engines behind adapters) and `service-health-checks` (the recheck is an additive setting there; see Open decisions in `design.md`). The measurement and target belong to issue #11. See [`openspec/traceability.md`](../../traceability.md).
