# Proposal: fewer-calls-core-flow

## Why
Issue #5, section 1. One question can make a dozen service calls, and there is no per-turn count to show whether a change helped.

## What Changes
- Log calls and time per route for each turn.
- Say the answer and the follow-up offer in one reply.
- Speak the "hold still" line without a wording call.
- Reuse the voice audio of a reply already spoken.
- Cap cloud label reads per read loop at three.

Held back: skipping the model label read when the rules found name and expiry (see `design.md`).

## Capabilities

### New Capabilities
- `fewer-calls-core-flow`: see [`specs/fewer-calls-core-flow/spec.md`](specs/fewer-calls-core-flow/spec.md).

### Modified Capabilities
None.

## Impact
`web/js/core/assistant.js`, `web/js/io/api.js`, `web/js/io/vision.js`, `web/js/app.js`, `backend/app/tts.py`. See [`openspec/traceability.md`](../../traceability.md).
