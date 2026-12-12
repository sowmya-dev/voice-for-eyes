# Proposal: stream-limits

## Why
In the stress test of 2026-12-12, a few very large messages on `/ws/stt` ran a 2 GB server out of memory: the server's default allows 16 MB each, and the size was checked only after it was read.

## What changes
- Messages on the speech stream are limited to 128 KB before they are read.

## Capabilities
### New capabilities
- `stream-limits`

## Impact
`backend/Dockerfile`, `docs/api/contract.md`.
