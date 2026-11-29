# Proposal: conversational-agent

## Why
The app talks like a machine. Every reply is a fixed sentence, and anything the keyword rules do not know ("understood", "artham ayyindi", "sare", "hn", "hello", "thank you") is treated as noise: the app reads the camera and says "I couldn't hear that clearly". The user asked on 2026-11-30 for a natural, smooth, two-way conversation, with Sarvam's model understanding what is said and choosing what to do: "We cannot hard define responses and dialogues, that's the whole point we use sarvam model, it should be natural, smooth and bi-directional conversation and agent should be smart to invoke respective action based on the conversation".

## What Changes
- Replies open and close the way a person talks, with a little small talk around each answer, worded differently each time.
- Sarvam's conversational model understands each utterance in the context of the conversation, in any supported language or a mix of them, and either talks or calls one of the app's actions (read the medicine, answer the app's question, get help, change the language, a command, describe the surroundings).
- Replies are worded by the model, so they sound natural and are not the same every time. Medicine facts still come only from the label, and safety and dosage sentences are spoken word for word as the rules give them.
- Acknowledgements and small talk get a natural reply, and an unclear request gets a short question back.
- Every model reply is checked before it is spoken. If it fails the check, or the model cannot be reached, the app uses the keyword rules and fixed sentences, as today.
- Emergencies are recognised before the model is asked, so help is never delayed.

## Capabilities

### New Capabilities
- `conversational-agent`: see [`specs/conversational-agent/spec.md`](specs/conversational-agent/spec.md).

### Modified Capabilities
None. `voice-interaction` (keyword rules become the fallback) and `medicine-label-reading` (who words the replies) are edited in their own changes, which are not archived yet.

## Impact
The text of what the user says, the conversation so far and the app's draft replies go to Sarvam, which already receives the speech audio and the spoken replies (D9, D12). No picture is sent. This departs from the prompt's keyword routing "without an LLM"; see D18 in [`openspec/traceability.md`](../../traceability.md).
