# Proposal: noise-filter

## Why
In a noisy place a question can be misheard. (#59)

## What changes
- The server can filter background noise out of the speech before it is recognised.
- It is off until someone turns it on, because a filter can make recognition worse.
- A script compares transcripts with and without it on a recording, to decide.
- It removes noise, not other people talking.

## Capabilities
### New capabilities
- `noise-filter`: cleaning speech before recognition.
### Modified capabilities
None.

## Impact
The speech relay, the backend image (a 0.5 MB model) and one setting.
