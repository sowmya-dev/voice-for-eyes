# Design: speaker-labels

## Context
`/ws/stt` (`backend/app/speech.py`) relays audio to Sarvam and transcripts back. Sarvam labels speakers only in its batch API, which is too slow for this. The server is an e2-small (2 GB).

A throwaway test on 2026-12-12 with six computer voices: WeSpeaker ResNet34 scored the same voice at 0.72 or more and different voices at 0.49 or less on sentences of about 2.3 s, taking about 33 ms each. On a 0.5 s "yes" the two ranges overlapped. **Real people have not been tried.**

## Design decisions

### D1. Match voices on the server (Agreed)
`final(start_s, end_s) -> audio slice -> embedding -> label`
The server already has the audio, so web and iOS share one implementation. Rejected: Sarvam batch (slow, and labels only within one file); a model in each app (built twice).

### D2. A small open model, run with sherpa-onnx (Proposed)
`wespeaker_en_voxceleb_resnet34_LM.onnx`, pinned by checksum, fetched when the image is built
Voice character depends little on language, but this is untested for Indian languages. The model's licence (stated as CC BY 4.0) is to be confirmed before release.

### D3. The app asks (Proposed)
`/ws/stt?voices=<random id the app makes, 16-64 of [A-Za-z0-9_-]>`
No `voices`, no work and no voice data. The same id after a reconnect keeps the same labels, which matters because quiet streams drop every minute.

### D4. Matching (Proposed)
`best = max cosine(v, known) ; best >= 0.6 -> that label, mean updated ; else known < 4 -> new ; else none ; audio < 1.5 s -> none`
0.6 sits between the two ranges above. A sentence too short to judge gets no label rather than a wrong one.

### D5. Memory only (Proposed)
`book: {id: (voices, last_used)} ; idle 10 min -> dropped ; at most 100 ids`
Nothing reaches disk or the log.

### D6. Never in the way (Proposed)
`no model | error | over 0.5 s -> send the transcript as it came`

## High-level architecture flow
```
app --audio--> /ws/stt --> Sarvam
                 |  keeps the last 60 s of audio
Sarvam --final--> server --slice--> voice model --> label --> app --> core hear({speaker})
```

## Low-level component design
- `backend/app/voices.py` (new): the model, the book of voices, matching.
- `backend/app/speech.py`: with `voices`, ask Sarvam for timestamps, keep recent audio, add `speaker` to each final.
- `backend/requirements.txt`: `sherpa-onnx==2.0.4`, `numpy`.
- `backend/Dockerfile`: `ADD --checksum=sha256:ce2c5db3fb2c438f1d58de35577c951bc27ea0d41ef74968de4a480a1a59e39b` the model.
- `docs/api/contract.md`: the parameter and the field.

## Data contracts
`WS /ws/stt?language_code=..&voices=<id>`; `transcript.final` gains optional `speaker: "1".."4"`. Version 1 only grows.

## Tool schemas
None.

## Agent flow
None.

## Open decisions
- Threshold 0.6 and the 1.5 s floor need tuning with real voices.

## Risks
- Noise hurts matching badly: with white noise at 10 dB the same voice scored as low as 0.43, under the threshold, so one person can get two labels. Untested on real people, Indian languages, or two people talking at once.
- Sarvam's `start_s` and `end_s` are assumed to count the audio as we sent it; this needs one check with a real key.
- Asking Sarvam for timestamps may change its timing.
- A voice signature is personal data under India's DPDP law: notice and consent in the apps need deciding before release.
