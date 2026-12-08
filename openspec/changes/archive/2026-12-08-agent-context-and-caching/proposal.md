# Proposal: agent-context-and-caching

## Why
Issue #5, section 2. Every model call carries more context than it needs, and the parts that never change are not guaranteed to come first and stay identical, which is what prompt caching needs.

## What Changes
- Keep each request's fixed part first and byte-identical, and lock it with a test.
- Send the wording call at most 4 turns of history (deciding keeps 12).
- Build the tool list once.
- Keep the stored cloud history at 4 turns.

Prompt-caching support was looked up and is recorded in `design.md`; nothing is built for it.

## Capabilities

### New Capabilities
- `agent-context-and-caching`: see [`specs/agent-context-and-caching/spec.md`](specs/agent-context-and-caching/spec.md).

### Modified Capabilities
None.

## Impact
`backend/app/agent.py`, `web/js/core/assistant.js`. See [`openspec/traceability.md`](../../traceability.md).
