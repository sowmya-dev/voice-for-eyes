# Proposal: speaker-labels

## Why
The core can keep a queue for each person (Saketh-77/VoAI-core#14), but nothing tells it who spoke. Sarvam's live speech recognition returns no speaker label.

## What changes
- An app may ask for speaker labels. Each finished sentence then says which voice it was: the same voice gets the same label.
- The server works this out itself. The audio goes nowhere new.
- A voice signature is kept in memory only, never written or logged, and dropped when idle. A voice signature is biometric data, so apps must tell users before asking for labels.
- An app that does not ask sees no change.
- Not included: the web and iOS apps asking for labels and passing them to the core.

## Capabilities
### New capabilities
- `speaker-labels`: who spoke each sentence.
### Modified capabilities
None.

## Impact
The speech stream and its contract, the backend image (a 25 MB model and one library) and server processor use.
