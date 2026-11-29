# Tasks

One task per requirement. Spikes and review gates are in `design.md`, not here.

## 1. conversational-agent

- [x] 1.1 [Requirement: Understood by the model] Add `POST /api/agent` decide mode and send each non-command, non-emergency utterance to it with the language, what the app waits for and the last turns, with tests. Verify: "Mixed language", "Follow-up in context", "Asked for the name", "Asks back".
- [ ] 1.2 [Requirement: Actions chosen by the model] Define the six actions, validate them on the server and run each through the matching intent path, with tests. Verify: "Action from free speech", "Printed detail", "Earlier medicine", "Command in a sentence", "Language asked for", "Unknown action".
- [x] 1.3 [Requirement: Natural replies around fixed facts] Add the word mode and have the model word everything spoken except dosage and safety answers, casually and on point, keeping the safety sentences, with tests. Verify: "Natural expiry answer", "On point", "Answer from the mesh", "Warning word for word", "Dosage word for word", "Expiry not found".
- [x] 1.4 [Requirement: Conversation like a person] Speak the model's conversational replies and handle them with an offer, the risk question or a move request waiting, with tests. Verify: "Acknowledged", "Small talk", "Agreeing to an offer", "Understanding the risk", "Talking while the strip is moved".
- [x] 1.5 [Requirement: Checked before it is spoken] Check worded and conversational replies before speaking them, with tests. Verify: "Made-up number", "Safety sentence changed", "Medicine fact in small talk".
- [x] 1.6 [Requirement: Rules when the model is unavailable] Fall back to the keyword rules on no key, error or timeout, and add the `CONVERSATION` switch, with tests. Verify: "No key", "Too slow", "Switched off".
- [x] 1.7 [Requirement: Emergencies before the model] Check emergency and unwell words before calling the model, and map get help, with tests. Verify: "Cannot breathe", "Missed by the keywords".
- [ ] 1.8 [Requirement: What goes to Sarvam] Limit what the requests carry, with tests on the request bodies. Verify: "No picture", "No label fields for understanding".
