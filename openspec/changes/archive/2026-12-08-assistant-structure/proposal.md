# Proposal: assistant-structure

## Why
Issue #5, section 4. `assistant.js` is 995 lines in one closure, `app.js` mixes wiring with state, and the same lists (languages, actions and topics, medical words) are written out in several places that must be kept in step by hand.

## What Changes
- Split `assistant.js` into modules; move the ports set-up out of `app.js`.
- One list of languages per side, and tests that the browser and server lists, actions and topics, and medical words agree.
- One engine choice in `ocr.py`; the three REST services as small classes on the shared client.

A refactor: behaviour does not change and every existing test stays green.

## Capabilities

### New Capabilities
- `assistant-structure`: see [`specs/assistant-structure/spec.md`](specs/assistant-structure/spec.md).

### Modified Capabilities
None.

## Impact
`web/js/core/assistant.js`, `web/js/app.js`, `web/js/core/agent.js`, `backend/app/*.py`. See [`openspec/traceability.md`](../../traceability.md).
