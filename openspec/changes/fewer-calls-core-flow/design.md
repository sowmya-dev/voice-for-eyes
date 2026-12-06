# Design: fewer-calls-core-flow

## Context
Issue #5, section 1. `deliver()` and `offerNext()` in `assistant.js` each word and speak a reply; `readWithBudget()` repeats a cloud read for up to 17 s; `/api/tts` calls Sarvam every time. Nothing is timed against live services (no keys here), so gains are stated as calls saved. See [`proposal.md`](proposal.md).

## Design decisions
All Agreed (user, 2026-12-06: "implement every section").

### 1. Count calls per turn
- **Status:** Agreed
- **Plain English:** Each call to the server is counted by route with its wait; the totals go in the turn's log entry.
- **Pseudo-technical:** `api.js post(): stats[route] += {n:1, ms}; takeCallStats() resets; hear() logs detail.calls`

### 2. Offer joins the answer
- **Status:** Agreed
- **Plain English:** The next offer ("all" or "expiry") is added to the answer before it is worded, so one wording call and one voice call do both. The count offer still waits for the count, so it stays separate.
- **Pseudo-technical:** `deliver(..., {offering}): offer = no risk, no task, not expired, no confirmation ? nextOffer(toldAfter(draft)) : null; segments.push(seg('confirm.'+offer)); state.offer set before sayText; return {offered}; finishMedicine -> offerNext only if !offered`

### 3. Hold-still line is fixed
- **Status:** Agreed
- **Plain English:** It is a short fixed sentence; wording it only adds a wait.
- **Pseudo-technical:** `PLAIN.add('look.still')`

### 4. Server keeps recent voice audio
- **Status:** Agreed
- **Plain English:** Audio is kept in memory by text, language and pace, capped at 32 MB, least recently used out first. Nothing is written to disk.
- **Pseudo-technical:** `tts.py: OrderedDict[(text, lang, pace)] -> audio; TTS_CACHE_BYTES = 32_000_000; hit -> move_to_end; success only -> store, evict; flow(cached=True)`

### 5. Three cloud reads per loop
- **Status:** Agreed
- **Plain English:** After three cloud reads the loop reads on the device, which costs no call.
- **Pseudo-technical:** `readWithBudget: capture({cloud: n < 3}); readLabel: options.cloud === false -> 'device'`

## High-level architecture flow
```text
turn -> decide -> read loop (3 cloud reads, then device) -> answer + offer worded once -> spoken once (or from kept audio) -> turn log with calls
```

## Low-level component design
| Component | Responsibility | Interaction |
|---|---|---|
| `api.js` stats | count and time calls | read by `app.js` per turn |
| `deliver()` | answer plus ready offer, spoken once | `words()`, `ports.say` |
| `readWithBudget()` | counts cloud reads | `ports.capture({cloud})` |
| TTS cache | audio by (text, lang, pace) | in front of `ask_sarvam_tts` |

## Data contracts
```text
CallStats = { [route]: { n: int, ms: int } }      turn log detail.calls
ports.capture(options?: { cloud?: boolean })
```

## Tool schemas
None.

## Agent flow
Unchanged order: understand, read, answer, offer. Safety sentences are still checked by `keepsFacts`.

## Open decisions
- **Held back: skip the model label read when the rules found name and expiry.** The model's expiry cancels the rules' expiry on a clash (`label-image-processing`, "Label read by two readers"); skipping the call removes that check. Needs your decision: keep it (recommended) or MODIFY that requirement.
- **Skipping wording for English or short replies** is not done; it changes what users hear.
- **`state.offer` is set before the reply is spoken**, so a "yes" during the answer counts as a yes to the offer.

## Risks
- Existing tests that expect a separate offer reply are updated.
- The wording model now sees the offer sentence and may reword it; `keepsFacts` still checks numbers, dates and must-say sentences.
