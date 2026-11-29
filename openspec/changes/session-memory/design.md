# Design: session-memory

## Context
Last stage of the pipeline. See [`proposal.md`](proposal.md) for the motivation.

**As built (2026-11-28):** Only identification, expiry and dosage answers are replayed. Count and safety-event answers are worked out again, because replaying an old count or symptom reply could be wrong; task 1.2 stays open until that is agreed.

**As built (2026-11-29):** A different strip starts fresh (decision 7), in `newStrip()` in `web/js/core/assistant.js`, tested in `web/test/strip.test.js`; each rule was broken on purpose once to show a test fails. A count question now makes one more strip-model call to check the strip, so a strip model is asked once more per count question. A remembered-count answer now also offers what has not been told, like every other medicine answer. Not handled: a new strip read only in part (an expiry with no name) is still added to the old one, because nothing in it differs yet.

**As built (2026-11-29):** The silent count runs once per strip (decision 6). A count question always looks again itself, whatever the silent count found.

## Design decisions
All decisions are **Proposed**. None is agreed until we brainstorm this change.

### 1. Plain in-memory objects
- **Status:** Proposed
- **Plain English:** Nothing about the session is written to storage.
- **Pseudo-technical:** `memory = { lastLabel, queue[] }; no localStorage, IndexedDB or cache`

### 2. Same question means same label, intent and wording
- **Status:** Proposed
- **Plain English:** An answer is reused only for the same question about the same medicine.
- **Pseudo-technical:** `key = labelId + intent + normalise(text); no labelId means no replay`

### 3. Replays are checked again
- **Status:** Proposed
- **Plain English:** A replayed answer still passes the safety rules.
- **Pseudo-technical:** `plan = memory.get(key); verdict = safety.evaluate(plan, lastLabel, today)`

### 4. One remembered label, gathered across reads
- **Status:** Agreed (user, 2026-11-28: "gather as much contents as it can from the strip ... save the contents in memory and answer back")
- **Plain English:** Every read adds what it found to one remembered label, so the name from the front and the expiry from the back add up. Follow-up questions are answered from it straight away. It is kept until "start over"; asking what a tablet is takes one look, and only a different strip replaces it. A different name means a different strip, so the remembered label is dropped.
- **Pseudo-technical:** `label = read if read.name or read.expiry differs from label's else merge(label, read); complete(label) = name && expiry; ask(q): if label.complete: q.aspect == 'all' ? (look once; differs ? new label : label) : answer(label) else read camera`

### 5. Count in the background
- **Status:** Agreed (user, 2026-11-28)
- **Plain English:** Once the label is complete, the tablets are counted once without making the user wait, and the count is kept for "How many are left?". Saying a tablet was taken forgets it.
- **Pseudo-technical:** `on complete: if countTablets: countTablets().then(c => label.count = c); on 'took': label.count = null`

### 6. One background count per strip
- **Status:** Agreed (user, 2026-11-29: "kick off dev, will take the 3 decisions later"), after the user reported on 2026-11-28 that the app still asks to show the strip again and again
- **Plain English:** The silent count after a label is read was repeated after every answer for as long as it found nothing. That spent two strip-model calls each time and achieved nothing. It is tried once per strip; a new try needs a reason: the user took a tablet, asks for the count, or shows a different strip.
- **Pseudo-technical:** `entry.countTried = true on the first background count; countInBackground() returns at once when entry.countTried; cleared on 'took', and a different strip is a new entry with the flag unset; a count question counts in the foreground whatever the flag says`

### 7. A different strip starts fresh
- **Status:** Agreed (user, 2026-11-29: "IF there is a change in name/ expiry/ count THAT MEANS, the user showed a different medicine, so in the session/ context we should not MIX UP data from previous medicine, rather talk consciously on the same one")
- **Plain English:** A different name, a different expiry, or a different number of tablets means the user is now holding another strip. Until now only the label was replaced. What had been told about the old strip still stopped the app from offering the new one's expiry, and the conversation the model was given still talked about the old medicine, so the two could be mixed up. Now everything about the old strip is put aside: its label, its count, what was told and offered, and the earlier turns. The first answer says "This is a different strip." (after any expired warning), so the user knows the switch was noticed. A count question now counts once more, because two strips of the same medicine look alike in name and expiry, and only the count tells them apart. A count that is one less after "I took one" is the same strip.
- **Pseudo-technical:** `capture(): merged = mergeReading(known, read); if known and merged === read: newStrip(); count(): fresh = countOnce(); if known.count is a number and fresh.n is a number and fresh.n != known.count and !known.tookSince: newStrip(), keep the reading; newStrip(): label = new entry; told = {}; offer = null; lastVerdict = null; dialog = dialog.slice(-1) if its last turn is the user's; switchedTurn = turn; deliver(): if switchedTurn == turn and draft.medicine: segments = [strip.different, ...segments] before the safety rules (which put an expired warning first)`

### 8. One look for every medicine question
- **Status:** Agreed (user, 2026-11-29: "now expiry was not read properly", then "same expiry that was read before." (a different strip was answered with the earlier strip's expiry))
- **Plain English:** Only "What is this tablet?" looked at the camera again. Any other question, such as "When does it expire?", was answered from memory, so after the user swapped strips the app gave the old strip's expiry. Now every medicine question takes one quick look first. A different strip is noticed (decision 7) and answered about; the same strip is answered from memory. There is still no request to hold still or move the strip unless the new strip cannot be read. Each question waits for one read of the label, a few seconds, the same as "What is this tablet?" already did. A "yes" to an offer made a moment ago does not look again. A look that reads only the name of the same medicine cannot tell two strips of it apart, so their expiry would still be the remembered one.
- **Pseudo-technical:** `medicine(): if remembered label complete and the medicine named is not another: if ctx.fromOffer: answer from memory; else glance = capture() (merges, or starts a new strip on a different name or expiry); complete(glance) ? answer(glance) : retry task`

### 9. A shelf of the medicines shown
- **Status:** Agreed (user, 2026-11-29: "try correlating existing data points with one another so IF user asks later down the road about A previously shown medicine, by the utterance of the name of the medicine or regrding its date, it should look up the data and asnwer it.")
- **Plain English:** Until now a different strip replaced the remembered one, so the first medicine was forgotten, and naming it later was treated as unclear speech. Now every medicine shown stays on a shelf for the session with everything read from it, and later questions are matched against it: by the medicine's name in what the user says, by a date they mention, or by the model, which is told the names on the shelf. An answer about an earlier medicine comes from what was kept, without the camera, starts with which medicine it is about, and goes through the same safety rules, so an expired one still gets its warning first. A medicine never shown is said to be unseen, not misheard.
- **Pseudo-technical:** `shelf: Map(normalise(name) -> {reading, count, at}), upserted after every read with a name; ask(text): item = shelf item (not the current one) whose name words (>= 4 letters) are in clean(text) ?? model's 'medicine' arg -> answer(intent, item.reading) with prefix shelf.about; dateIn(text) (month name and/or 20xx) and no item named -> items whose expiry (or, with made/mfg words, manufacturing date) matches -> shelf.match | shelf.none; list words -> shelf.list; a brand+strength not on the shelf -> shelf.unseen`
- **As built (2026-11-29):** `web/js/core/shelf.js` (matching) and the shelf in `web/js/core/assistant.js`, tested in `web/test/shelf.test.js`. A question that names a shelved medicine counts as a request, so it is answered even while the risk question waits. Live, the model turned "and the first one I showed you, is that still okay?" into the expiry of Spasmonil, and "okacet expiry kab hai?" into Okacet's. Dates are matched by month names in English and by four-digit years in any language; month names in Hindi, Telugu or Kannada are left to the model.

## High-level architecture flow
```text
intent + current label -> memory lookup --hit--> rule engine -> speech
                              --miss-> build answer -> rule engine -> speech -> store
```

## Low-level component design
| Component | Responsibility | Interaction |
|---|---|---|
| SessionMemory | holds the last label and queue | read before the AnswerBuilder, written after speech |

## Data contracts
Proposed. A type used by several changes is defined once, in the change that owns it.

```text
MemoryEntry   = { labelId: string, questionKey: string, plan: ResponsePlan, askedAt: ms }
SessionMemory = { lastLabel: LabelReading|null, queue: MemoryEntry[] }
```

## Tool schemas
```text
memory.find(labelId, questionKey) -> MemoryEntry|null
memory.store(MemoryEntry) -> void
```

## Agent flow
before composing: confirm the current label -> look up -> replay or build -> store.

## Open decisions
- The queue has no size limit in the prompt. Recommendation: keep the last 20 entries.
- Whether a differently worded question counts as repeated. Recommendation: only the same intent and normalised wording.


## Risks
- A new strip mistaken for the old one would replay the wrong answer. Mitigation: read the current label before replaying.
- A strip swapped for one with the same name and expiry keeps the first strip's count until "start over" or "I took one".
