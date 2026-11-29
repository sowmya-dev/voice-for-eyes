# Design: safety-rules

## Context
Gatekeeper between the draft answer and speech. Pure logic, testable without camera, microphone or models. See [`proposal.md`](proposal.md) for the motivation.

**As built (2026-11-28):** Serious symptoms skip the camera: the 108 instruction is spoken first, then the label is read for the expired warning. The dialer check on a real phone (task 1.12) is not done.

## Design decisions
All decisions are **Proposed**. None is agreed until we brainstorm this change.

### 1. A pure function checks every answer
- **Status:** Proposed
- **Plain English:** The same inputs always give the same safe answer.
- **Pseudo-technical:** `evaluate(plan, label, today) -> verdict; no network, no model`

### 2. Strict EXP parsing
- **Status:** Proposed
- **Plain English:** Only a date printed next to EXP is an expiry date.
- **Pseudo-technical:** `expiry = parseDateNextTo("EXP", acceptedText) or null; never fill in a missing month or year`

### 3. Expired wins
- **Status:** Proposed
- **Plain English:** An expired medicine gets the warning first and no dosage.
- **Pseudo-technical:** `if expired: segments = [warning] + segments without dosage; requiresConfirmation = true`

### 4. One repeat for confirmation
- **Status:** Proposed
- **Plain English:** The app asks if the risk is understood and repeats once unless the user clearly confirms.
- **Pseudo-technical:** `speak(answer); ask(); if reply not in confirmWords[lang]: speak(answer) once`

### 5. The emergency instruction is fetched before it is needed
- **Status:** Proposed (needed because replies now come from a network voice)
- **Plain English:** When the app starts, and whenever the language or speed changes, it downloads the 108 sentence and keeps it in memory. In an emergency that sentence plays at once, even offline, and the rest of the reply follows.
- **Pseudo-technical:** `tts.prepare(safety.emergency, lang); say(text): if text starts with a prepared sentence: play it from memory, then speak the rest`

### 6. Help first, label after
- **Status:** Agreed (user, 2026-11-28)
- **Plain English:** Someone who feels unwell hears what to do at once. The app used to read the label first, which took many seconds. Now it says the instruction, then reads the label and adds the expired warning or expiry-soon notice if one applies. It reads again even if it saw a label earlier, because the strip may have changed. The emergency path does the same.
- **Pseudo-technical:** `urgent(instruction): deliver(instruction, lastLabel) ; if lastLabel not expired: label = read() ; if window(label) in {expired, week, month} and not already said: speak(warning|notice); if expired: risk check`

### 7. "Understood" answers "Do you understand the risk?"
- **Status:** Agreed (user, 2026-11-29: "when user says \"understood, artham ayyindi, sare, hn\" agrent should acknowledge and should be able to speak normally too like a human")
- **Plain English:** The most natural answer to "Do you understand the risk?" is "understood", "artham ayyindi" or "samajh gaya", but only yes words counted, so the warning was repeated to someone who had just said they understood. Words of understanding or agreement now confirm. "Hmm" and "thank you" still do not, because they do not show the warning was understood.
- **Pseudo-technical:** `confirmsRisk(text) = isConfirm(text) || acknowledgement(text) in {'understand', 'agree'}; filler ('hmm') and chat never confirm`

### 8. Every labelled date read; the expiry only from an EXP word
- **Status:** Agreed (user, 2026-11-29: "the MFG and EXP are both clearly mentioned, AUG 2024, and JUL 2026, but it was only able to read AUG 2024 and NOT jul 2026. FIX, NOT JUST FOR THIS SPECIFIC image, but the pattern behind it", "THE OCR should be able to read multiple DATES", "GATHER AS MANY ENTIRES AS YOU CAN READ AND PRASE and save in the metadata mesh, there IS NO FIXED SET OF PARAMS ot read")
- **Plain English:** Only a bare "EXP" right before a date counted, so "Expiry Date: JUL. 2026" gave no expiry at all, and a label printed in a column beside its date could never pair. Now every date is read with its own label. The expiry is the date whose label is an EXP word (EXP, Exp. Dt., Expiry, Expiry Date, Expires), whether the date follows it, sits beside it in a column, or is printed just below it. A date labelled Mfg, Mfd, Packed or anything else is kept under that label and never used as the expiry. A sentence that only mentions the expiry ("do not use after the expiry date") gives none. "Use before" and "Best before" are still not accepted: the prompt allows dates beside "EXP" only.
- **Pseudo-technical:** `tokens = EXP-word | MFG-word | other label | date, in reading order; a date right after a label pairs with it; labels left without a date wait (first in, first out) for the dates of the next rows (columns); a label word followed by other words is not a label; expiry = the first date paired with an EXP word; parseExpiry(text) = that rule on one line`

### 9. Dates however they are printed
- **Status:** Agreed (user, 2026-11-29: "You might not always get the exp, mfg/mfd sometimes two dates can be places side by side, up and down, or only EXP WITH or WITHOUT label, they could be blurred but we should always be able to handle all these use cases")
- **Plain English:** Measured on 2026-11-29 on the ten photos of the user's VoAI dataset (cartons of Spasmonil, Siloswift D8, Azicip 250, Okacet, Acecloflam-SP and Kaveri, front and back), each read once by Cloud Vision at 1600 px and scored against what is printed: 26 of 47 fields right. The worst: on a carton with its labels in a coloured side column, the Mfg date 07/2026 was taken as the expiry. On cartons the batch, dates and price are stamped by a machine in a column of their own that rarely lines up with the printed labels, so pairing by row took a price for the expiry or a Mfg date for the expiry. Now a block of labels and the values beside it are paired in order, each value going to the next label that can take it (a date to a date label, an amount to the price, a code to the batch). Two dates with no label: the later is the expiry, because a medicine always expires after it is made. A lone unlabelled date is not trusted as the expiry. An expiry not later than its manufacturing date means one of them was misread, so neither is used, and a blurred label gives "not found" rather than a wrong date.
- **Pseudo-technical:** `block = consecutive rows that start with a label; values = the value-like segments to their right (colon tails included), top to bottom; assign each label in order the next value of its type; then: no EXP-labelled date and exactly two dates -> later = expiry (inferred), earlier = manufactured; one unlabelled date -> kind 'date'; expiry <= manufactured -> both dropped`
- **As built (2026-11-29):** `matchInOrder` in `web/js/core/entries.js` (an order-preserving match by type and distance). On the ten VoAI photos the dates went from 6 of 12 right with 1 wrong (a Mfg date as the expiry) to all readable dates right and none wrong.

## High-level architecture flow
```text
draft ResponsePlan + LabelReading + today -> RuleEngine -> SafetyVerdict -> speech
                                                             |
                                       requiresConfirmation -> ConfirmationState -> repeat at most once
```

## Low-level component design
| Component | Responsibility | Interaction |
|---|---|---|
| ExpiryParser | finds the EXP date | reads AcceptedField |
| RuleEngine | applies the rules in order | called by the pipeline for every plan, including replays |
| ConfirmationState | tracks the pending risk question | consumes the `yes` intent |

## Data contracts
Proposed. A type used by several changes is defined once, in the change that owns it.

```text
Expiry            = { year: int, month: int, day: int|null, sourceText: string } | null
SafetyVerdict     = { plan: ResponsePlan, expired: true|false|'unknown', removed: string[], requiresConfirmation: bool }
ConfirmationState = { pending: ResponsePlan|null, repeated: bool }
```

## Tool schemas
```text
safety.parseExpiry(AcceptedField) -> Expiry
safety.evaluate(ResponsePlan, LabelReading, today) -> SafetyVerdict
safety.confirm(ConfirmationState, Utterance) -> 'confirmed'|'repeat'|'done'
```

## Agent flow
draft plan -> evaluate -> speak the verdict plan -> if confirmation is required, ask -> confirmed: continue; otherwise repeat once and continue.

## Open decisions
- Which words in each language count as a serious symptom. They need review, and a doubtful transcript should lean towards giving the emergency instruction.
- A web app cannot place a call by itself: a `tel:108` link opens the dialer and the user or a helper presses call. Browsers may require a tap first; many laptops cannot call. Needs a check on a real phone.
- The user chose on 2026-11-28 to open the dialer with 108 for now. 108 may not reach an ambulance everywhere; revisit adding 112, India's national emergency number.
- R6: confirm words for the other languages, and what happens after the repeat. Recommendation: reviewed words per language; ask once, repeat once, then listen.
- R9 settled by the user on 2026-11-28: "EXP 12/2027" means the medicine expires in December 2027, so it stays valid through 31 December 2027. MFG is the manufacturing date and is never an expiry.
- "Best before" appears on some strips. Not yet decided whether it counts as an expiry marker, or what to do when it is relative, such as "best before 24 months from manufacture".
- R4: behaviour of the safety intent.

## Risks
- A wrong device date changes the expiry result. Mitigation: none in the prompt; raise in review.
- An OCR digit error in a date. Mitigation: two-copy agreement and sample strip tests.
