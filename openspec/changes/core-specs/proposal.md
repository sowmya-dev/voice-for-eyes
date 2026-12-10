# Proposal: core-specs

## Why
The product logic now lives in `VoAI-core`, but its behaviour was still specified here. Whoever changes the core must find the behaviour it has to keep next to the code, and the mobile apps rely on the same specs.

## What Changes
- Behaviour that `VoAI-core` carries out moves to that repository, with its open tasks. A requirement that mixed core and web or server behaviour is split, so each repository states only its own part.
- A note, `docs/where-to-work.md`, says which repository a new feature goes in.
- This repository keeps a contract with the core: what the web app relies on, where behaviour is specified and which release is used.
- The architecture diagrams show the core and the planned mobile apps.

No behaviour changes. Nothing is removed from the product.

## Capabilities

### New Capabilities
None.

### Modified Capabilities
- `core-contract`: adds where core behaviour is specified.

## Impact
`openspec/specs/`, open changes, `openspec/traceability.md`, `docs/`. No code.
