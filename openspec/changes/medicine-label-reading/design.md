# Design: medicine-label-reading

## Context
Turns a trusted LabelReading and an Intent into a spoken answer. Depends on label-image-processing, safety-rules and language-support. See [`proposal.md`](proposal.md) for the motivation.

**As built (2026-11-28):** Intent names stay the eight in the spec; count, expiry and nutrition are an `aspect` of identify. A printed pack quantity is spoken as printed, never as the number left. With no strip model, a count question says it cannot count. Replies were first spoken only by the browser, which was silent for Telugu and Kannada on this laptop; decision 4 replaces that. Food labels read nutrition rows only; identifying a food pack without an "EXP" date goes to the unreadable steps. Two strips are not handled.

**As built (2026-11-29, the mesh):** `web/js/core/entries.js` pairs labels and values and tags dates; `extractFields` and `agree` in `web/js/core/label.js` keep entries two copies agree on and take the expiry and manufacturing date from them; answers to printed-detail questions come from `findEntry`. Tested on the Cloud Vision lines of the user's Azithral photo (`web/test/fixtures/azithral-ocr.json`): expiry July 2026, Mfg August 2024, Batch No. AT2408, MRP 210.00, Colour, licence number. Live, the model turned "is strip ka price kitna hai?" into the detail action with the printed label "MR.P". Told to prefer a printed line over a "not found" draft, it still repeated the draft, so the label is now picked when deciding, not when wording. Not handled: a label and value with no colon inside one OCR line ("B.No. AT12"); "Use before" and "Best before" dates.

**As built (2026-11-29):** The count is offered only when it is already remembered (decision 8). A silent count that is still running when the answer ends is waited for, and nothing is offered if the user has moved on by then.

## Design decisions
All decisions are **Proposed**. None is agreed until we brainstorm this change.

### 1. Templates, never free text
- **Status:** Proposed
- **Plain English:** Every sentence comes from a prepared template filled with accepted values.
- **Pseudo-technical:** `plan = [segment(templateId, slots)]; a segment is dropped or replaced by "cannot read" when a slot is null`

### 2. Fixed danger-first order
- **Status:** Proposed
- **Plain English:** Warnings come first, then name, purpose, expiry and quantity.
- **Pseudo-technical:** `order = [warning?, name, purpose?, expiry, quantity?]; the rule engine may prepend or remove segments`

### 3. Purpose is a table lookup
- **Status:** Proposed
- **Plain English:** The app states what a medicine is for only if its ingredient is in the bundled table.
- **Pseudo-technical:** `purpose = table[normalise(ingredient)] or null`

### 4. Sarvam voice for replies
- **Status:** Agreed (user, 2026-11-28)
- **Plain English:** The Windows laptop has no Telugu or Kannada voice, so replies are spoken by Sarvam through our server. This sends the reply text, including medicine names and any printed dosage, to Sarvam. If Sarvam cannot be used, only a voice already on the device is used. An online browser voice is used only while cloud help is on. If nothing can speak, a warning sound plays and the screen says so.
- **Pseudo-technical:** `say(text, lang): if server voice available: wav = POST /api/tts {text, lang, pace}; play through Web Audio (stop = 150 ms fade) ; else or on failure: voice = browser voices for lang where localService or cloudHelp; if voice: utterance.voice = voice; speak; else tone + notice, result 'unspoken'.  speak() is never called without an explicit voice.`

### 4a. A livelier voice
- **Status:** Proposed (the owner asked on 2026-12-13 for a more human voice; which voice is theirs to choose by ear)
- **Plain English:** The same male voice, allowed to vary more. The voice and the amount are server settings.
- **Pseudo-technical:** `tts(speaker = TTS_SPEAKER ?? shubh, temperature = TTS_TEMPERATURE ?? 0.8)`
- **Checked on 2026-12-13:** strengths spoken at 0.8 in English, Hindi and Telugu were recognised back correctly.

### 5. How replies are made to sound natural
- **Status:** Proposed (the user asked on 2026-11-28 for smoother voices)
- **Plain English:** The voice read capital names letter by letter ("D O L O six five zero") in all four languages. Names are now said as words, and Sarvam's text clean-up is on. We kept the `bulbul:v3` voice. The newer `bulbul:v4-flash` conversational voices sound like a good fit, but in a round-trip check they gave a wrong or incomplete strength ("Dolo 615" in English; "650" cut short in Kannada), so they are not used. In Kannada the `v3` voice also failed on most strengths unless the digits are read one at a time (2 of 8 correct normally, 8 of 8 digit by digit).
- **Pseudo-technical:** `speech = forSpeech(text, lang): capital words of 4+ letters -> Capitalised; "Name-650" -> "Name 650"; kn: digits after a Latin name spaced (not years). Server: model=bulbul:v3, speaker=shubh, enable_preprocessing=true. Prepared in advance: the 108 sentence and the risk question; the rest of a reply is fetched while they play.`

### 6. Talk like a person, from fixed templates
- **Status:** Agreed (user, 2026-11-28: "let it talk to user like a human rather than a robot")
- **Plain English:** Answers are full sentences, the app says when it is still reading instead of going quiet, and it offers the next useful thing (the expiry, then the count) as a question. It never invents text: every sentence is a template, and the safety sentences are unchanged.
- **Pseudo-technical:** `id.purpose = "This is {name}, {purpose}."; on first extra read with partlyRead(label): say look.still(name); after deliver(plain answer): told += aspects said (identify -> all + expiry); next = first of [all, expiry, count] not told and available; state.offer = {aspect: next}; say confirm.<next>`

### 7. Everything printed is kept, largest letters first
- **Status:** Agreed (user, 2026-11-28: "The text contents will take precedence by their font size ... have everything collected, read, understood, managed in state")
- **Plain English:** A strip's biggest letters matter most: the brand, then strength and ingredient, then smaller print. Every line two copies agree on is kept with its letter size, grouped as largest, larger, large or small, and remembered with the rest of the label. Asked what is written, the app reads it biggest first, a few lines at a time. Dosage lines stay out of that reading so the dosage rules still apply.
- **Pseudo-technical:** `texts = agreed lines -> {text, size: size ?? box.h, tier: size/max >= .8 largest, >= .55 larger, >= .35 large, else small}, sorted by size desc; mergeReading unions texts by normalised text (keep the larger size); intent identify/text -> read texts.filter(not dosage).slice(start, start + 8); more -> offer {aspect: text, start + 8}`

### 8. Offer the count only when it is already known
- **Status:** Agreed (user, 2026-11-29: "kick off dev, will take the 3 decisions later"), after the user reported on 2026-11-28 that the app still asks to show the strip again and again
- **Plain English:** "Do you want to know how many tablets are left?" was offered whenever a strip model was set up, even when counting had just failed, and a "yes" then asked the user to show the strip. An offer must be something the app can answer on the spot, so the count is offered only when a count is already remembered.
- **Pseudo-technical:** `offerNext(): after 'all' and 'expiry', await state.label.counting if a silent count is running; stop if the turn is stale; offer 'count' only if typeof state.label.count === 'number'` (before: whenever a strip model was configured)

### 9. Every printed entry, kept as a mesh of label and value
- **Status:** Agreed (user, 2026-11-29: "the MFG and EXP are both clearly mentioned, AUG 2024, and JUL 2026, but it was only able to read AUG 2024 and NOT jul 2026. FIX, NOT JUST FOR THIS SPECIFIC image, but the pattern behind it", "THE OCR should be able to read multiple DATES", "GATHER AS MANY ENTIRES AS YOU CAN READ AND PRASE and save in the metadata mesh, there IS NO FIXED SET OF PARAMS ot read")
- **Plain English:** The camera reads the whole strip, but the app kept a fixed handful of fields and threw the rest away, and even the expiry was missed when it was printed as "Expiry Date" in a column. Checked on 2026-11-29 with the user's photo of Azithral 500 (one Cloud Vision call): every date and value was read ("Mfg Date" / "AUG. 2024", "Expiry Date:" / "JUL. 2026", "Batch No." / "AT2408"); only the pairing failed. Now every label is paired with its value, however it is printed, and kept as an entry: no fixed list. Dates are tagged so the manufacturing date is never taken for the expiry (safety-rules decision 8). The user can ask about any printed detail, and the answer is the value as printed. Like other fields, an entry needs two copies that agree.
- **Pseudo-technical:** `entries(rows) -> [{label, value, date?, kind: expiry|manufactured|date|text}]; pairs: 'LABEL : VALUE' in a row; within a row, a label segment followed by a value segment (OCR lines in x order); a row ending in a label (or ':') with the next row a value; marker-date tokens inside one line ('MFG 01/2025 EXP 12/2027'); agree(): an entry is kept when two copies give the same normalised label and value; mergeReading(): union by label, first value kept; detail question -> best entry by label words and synonyms (price -> M.R.P., made -> Mfg Date, batch -> Batch No.) -> "The {label} is {value}." | detail.none`

### 10. Brand name, per-strip count and generic line, from the dataset
- **Status:** Agreed (user, 2026-11-29: "check VoAI in ~/Desktop, it has Medical Strips Dataset with images and appropriate names, test on the current setup and close gaps, Rewire the very neural workflow than hardcoding for these images.")
- **Plain English:** Measured on 2026-11-29 on the ten photos of the user's VoAI dataset (cartons of Spasmonil, Siloswift D8, Azicip 250, Okacet, Acecloflam-SP and Kaveri, front and back), each read once by Cloud Vision at 1600 px and scored against what is printed: 26 of 47 fields right. The worst: on a carton with its labels in a coloured side column, the Mfg date 07/2026 was taken as the expiry. The name was the largest text, which on many cartons is the generic line ("Dicyclomine Hydrochloride and Paracetamol Tablets"), not the brand (Spasmonil). Now a line that names a dosage form (Tablets, Capsules, mg, IP) is never the name; the brand is the largest of the rest. The per-strip count of "20 x 7 x 10 Tablets" is the last number. That generic line, across up to two lines, is the composition when no "Composition" line is printed. Machine-printed entries with no colon ("B. NO. 6N40070", "Rs.31.94") are split into label and value.
- **Pseudo-technical:** `name candidates exclude /tablets?|capsules?|\bmg\b|\bip\b|syrup/i; packSize: A x B x C -> C; generic block: up to 2 rows ending in a dosage form, joined; inline entry: /^((?:[A-Za-z]{1,6}\.\s?){1,3})\s*(\S*\d.*)$/ -> label, value`

## High-level architecture flow
```text
Intent + LabelReading -> AnswerBuilder -> draft ResponsePlan -> rule engine -> TemplateRenderer -> Speaker
                                   ^
                             ingredient table
```

## Low-level component design
| Component | Responsibility | Interaction |
|---|---|---|
| AnswerBuilder | chooses segments for the intent | reads LabelReading and IngredientTable |
| IngredientTable | bundled static data | returns a purpose key or null |
| TemplateRenderer | fills per-language templates | uses SessionLanguage |
| Speaker (`web/js/io/tts.js`) | Sarvam audio through Web Audio, browser voice as fallback | stopped by the interruption handler |
| `/api/tts` (FastAPI) | calls Sarvam `text_to_speech.convert` with the server key | used by Speaker |

## Data contracts
Proposed. A type used by several changes is defined once, in the change that owns it.

```text
IngredientEntry = { ingredient: string, purposeKey: string }
Segment         = { templateId: string, slots: Record<string,string> }
ResponsePlan    = { intent: Intent.name, labelId: string|null, lang: BCP47, segments: Segment[], containsDosage: bool }
Template        = { templateId: string, lang: BCP47, text: string }
TtsRequest      = { text: string (1..2500), lang: 'en'|'hi'|'te'|'kn', pace: 0.5..2.0 }
TtsResponse     = { audio: base64 WAV } | { error: 'key_not_set'|'rate_limited'|'unavailable' }
```

## Tool schemas
```text
ingredients.lookup(ingredient) -> purposeKey|null
compose.build(Intent, LabelReading) -> ResponsePlan
compose.render(ResponsePlan) -> string
speech.say(string, lang) -> 'end' | 'cancelled' | 'unspoken'
POST /api/tts TtsRequest -> TtsResponse     (server: model bulbul:v3, speaker shubh, enable_preprocessing, language_code <lang>-IN)
```

## Agent flow
intent -> build draft plan -> safety rules return the allowed plan -> render in the session language -> speak.

## Open decisions
- R2 settled by the user on 2026-11-28: the camera may count visible tablets, for the count only, never for dosage.
- How to count them. PaddleOCR reads text and cannot count tablets, and medicine questions do not go to the cloud. Proposed: count on the device with OpenCV, and accept a number only when two processed copies agree. A printed pack quantity is not the number left. Needs tests with full, part-used, glared and cut strips.
- R4: behaviour of the safety intent. Recommendation: read matching printed warnings only and never say "safe".
- R7 (settled 2026-11-28): decision 4. Open: whether a spoken English notice should accompany the warning sound when no voice exists.
- R9: month-only expiry dates and rounding of "in three months".

## Risks
- A device may lack a voice for the language. Mitigation: detect it and tell the user.
- Food and nutrition layouts differ widely. Mitigation: state only what is readable.
