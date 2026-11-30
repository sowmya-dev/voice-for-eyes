# Tasks

One task per requirement. Spikes and review gates are in `design.md`, not here.

## 1. failure-recovery

- [x] 1.1 [Requirement: Noisy speech] Implement cross-check, repeat-or-quieter, label reading, request confirmation and repeat-question steps, with tests. Verify: "Treated as unclear", "Resolved by camera text", "Unresolved", "Still not fully understood", "Likely request", "Still unclear".
- [x] 1.2 [Requirement: Repeat after clarification] Begin the clarified reply with what was heard, with a test. Verify: "Clarified".
- [x] 1.3 [Requirement: Unknown intent ladder] Implement the three unknown-intent steps, with a test. Verify: "Escalation".
- [x] 1.4 [Requirement: Clean before asking again] Enforce five seconds of cleaning, or 17 once a field is read, before any movement request, with tests. Verify: "Blurry label", "Partly read label".
- [x] 1.5 [Requirement: Unreadable label response] State readable information, then what is missing ("The expiry date is not found." for the expiry), then the move sentence, with tests. Verify: "Expiry not found", "Name unreadable", "One exact direction".
- [x] 1.6 [Requirement: Nothing from unclear text] Block guesses and dosage from unclear text, with a test. Verify: "Unclear dosage".
- [x] 1.7 [Requirement: Retry limit for an unreadable label] Limit all requests to 3, camera ones included, then give the final message (the expiry not found, when only the expiry is missing) and return to the landing screen, with tests. Verify: "Readable on a retry", "Camera requests count too", "Back to the landing screen", "Third retry fails", "Expiry still not found".
- [ ] 1.8 [Requirement: Cut strip] Detect a cut-off expiry and skip movement retries, with tests. Verify: "Expiry cut off", "Not sure it is cut".
- [x] 1.9 [Requirement: Whole strip for a count] Ask at most once per strip in a session (the entire strip, just one strip, or the printed side), then answer honestly with what was seen and never ask again for that strip, with tests. Verify: "Strip not fully visible", "More than one strip in view", "Asked again about the same strip", "Request screen", "Counted on a retry", "One request, then an honest answer", "Used pockets seen, nothing left to work out".
- [x] 1.10 [Requirement: Camera check first] Check the camera before asking to move the medicine, with tests. Verify: "Shaky phone", "Moving but sharp", "Hazy camera", "Camera fixed".
