# Proposal: api-contract

## Why
The iOS and Android apps will be built against the backend. Without a written, stable contract, they must read the backend code, and any backend change can break them.

## What Changes
- A written contract for every route of the backend: `docs/api/contract.md`.
- A rule that version 1 only grows, and that anything else gets a new path.
- A check that fails when the backend and the contract disagree.

Not in this change: any change to what the backend does, the access token, and cloud deploy.

## Capabilities

### New Capabilities
- `api-contract`: what apps can rely on from the backend, and how it may change.

### Modified Capabilities
None.

## Impact
New `docs/api/contract.md` and one backend test. No route changes.
