# Design: noise-filter

## Context
The web app already asks the browser for noise suppression, and iOS uses Apple's voice processing. `/ws/stt` forwards the audio to Sarvam unchanged.

A test on 2026-12-12 with computer voices and white noise: the GTCRN model cost about 35 ms per second of audio, and made **voice matching worse** (same voice at 10 dB: mean 0.56 noisy, 0.45 filtered). Its effect on recognition has **not been measured**.

## Design decisions

### D1. A second filter on the server (Proposed)
`audio -> GTCRN (streaming, sherpa-onnx) -> Sarvam`
One place for web and iOS, with the library `speaker-labels` already adds. Rejected: separating the target speaker, which would silence the other people the app now serves.

### D2. Off by default (Proposed)
`DENOISE=on ? filtered : as it came`
Turn it on only after real recordings show better transcripts.

### D3. Voice matching keeps the unfiltered audio (Proposed)
`keep(original) ; send(filtered)`
The test above showed the filter harms matching.

## High-level architecture flow
```
app --audio--> /ws/stt --keep original--> voice matching
                   \--filter (if on)--> Sarvam
```

## Low-level component design
- `backend/app/noise.py` (new): one streaming filter for each connection.
- `backend/app/speech.py`: filter what is sent when it is on.
- `backend/Dockerfile`: the model, pinned by checksum.
- `scripts/noise-compare.py`: transcribes a WAV file both ways.

## Data contracts
Setting `DENOISE`: `on` or unset. The stream contract does not change.

## Tool schemas
None.

## Agent flow
None.

## Open decisions
- Whether to turn it on: decided by the comparison on real recordings.

## Risks
- Recognition may get worse.
- The comparison uses Sarvam and costs money.
