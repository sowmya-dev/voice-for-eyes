# Design: noisy-rooms

## Context
The web app pins one VoAI-core release.

## Design decisions

### D1. Take VoAI-core 1.6.2 (Agreed)
`web/package.json: voai-core 1.2.0 -> 1.5.0 -> 1.6.2` (1.6.2: the usual-use line after the details, no limit on waiting questions; owner, 2026-12-13)
The owner asked for the fixes to reach every app.

## High-level architecture flow
```
VoAI-core release -> web build -> server image
```

## Low-level component design
- `web/package.json`, `web/package-lock.json`.

## Data contracts
Unchanged.

## Tool schemas
None.

## Agent flow
None.

## Open decisions
None.

## Risks
- The web app has not been tried by hand with 1.6.2.
