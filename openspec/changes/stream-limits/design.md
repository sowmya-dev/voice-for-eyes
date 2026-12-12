# Design: stream-limits

## Context
In the stress test of 2026-12-12, a few very large messages on `/ws/stt` ran a 2 GB server out of memory: the server's default allows 16 MB each, and the size was checked only after it was read.

## Design decisions

### D1. Limit at the server, before the message is read (Proposed)
`uvicorn --ws-max-size 131072 --ws-max-queue 8 --ws-per-message-deflate false`
The largest frame an app sends is 64,000 characters. Compression is off so a small packet cannot grow large.

## High-level architecture flow
```
app --> uvicorn (refuses over 128 KB, code 1009) --> /ws/stt
```

## Low-level component design
- `backend/Dockerfile`: the three flags.

## Data contracts
A message over 128 KB closes the stream with code 1009.

## Tool schemas
None.

## Agent flow
None.

## Open decisions
- A cap on how many streams one server takes: not set.

## Risks
- The flags apply only to the container; a server started by hand has the defaults.
