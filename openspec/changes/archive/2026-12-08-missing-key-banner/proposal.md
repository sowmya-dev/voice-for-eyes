# Proposal: missing-key-banner

## Why
Every key in `.env` is optional, and the app already starts and works without them: each feature either falls back (keyword rules, the browser's voice, the on-device label reader) or says it cannot help. But the person using or judging the app cannot tell that an answer was weaker, or missing, because a key was not set. A short notice at the moment it matters makes that visible without stopping the app.

## What Changes
- The app status tells the browser whether each service key is set: yes or no, never the key.
- When a step that needs a key runs without it, a banner slides down from the top for 5 seconds: "Key not set to perform {operation}".
- The steps are voice input, understanding your question, spoken replies, label reading, tablet counting, describing surroundings and general questions.
- Several steps at once share one banner. Screen readers announce it; the app's own voice does not say it.
- Each step keeps working as it does today.

## Capabilities

### New Capabilities
- `missing-key-banner`: see [`specs/missing-key-banner/spec.md`](specs/missing-key-banner/spec.md).

### Modified Capabilities
None. The last sentence of `platform-and-privacy: Swappable vision engines` ("The browser SHALL learn only which engines are in use") is edited in place to allow the key yes/no, as G3 asks for a change that is not archived.

## Impact
Builds on `platform-and-privacy` (Runs with Docker and no keys), `cloud-assistance` (Missing cloud key), `conversational-agent` (Rules when the model is unavailable) and `service-health-checks`. Their behaviour is unchanged: the existing "speech key is not set" and "cloud key is not set" notices stay. This comes from a user decision on 2026-11-30, not from the problem statement. See [`openspec/traceability.md`](../../traceability.md).
