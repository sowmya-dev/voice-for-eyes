# Design: language-support

## Context
Supplies the language of each utterance and of the session to the other changes. No language handling exists in the code yet. See [`proposal.md`](proposal.md) for the motivation.

**As built (2026-11-28):** English, Hindi, Telugu and Kannada only. Sarvam auto-detects the language of each utterance; an Indian script in the words decides the reply language. "Confident" is a probability of 0.7 (R10 still open). Keyword lists and templates are not reviewed by native speakers.

**Built (2026-12-08):** the registry (`REGISTRY` in `web/js/core/language.js`, `UNDERSTOOD` in `backend/app/config.py`, kept equal by a test); recognition for all 22 languages and English; naming any of them; the Hindi stand-in for the twelve languages Bulbul cannot voice, with its once-only notice; and, for Bengali, Gujarati, Malayalam, Marathi, Odia, Punjabi and Tamil, reply text (`web/js/core/reply-text/`, 131 sentences each), interface strings (`web/strings.json`), keyword, confirm and command words (`web/js/core/more-words.js`), Noto Sans fonts and the server's language list. All of the new text was written by Claude and is **not reviewed by native speakers**, including the emergency, dosage and expired-medicine lines.

**Scope (2026-12-08, revised the same day):** two tiers. *Understood*: 22 scheduled Indian languages and English (`saaras:v4`). *Voiced and answered*: Bengali, Gujarati, Hindi, Kannada, Malayalam, Marathi, Odia, Punjabi, Tamil, Telugu and English (`bulbul:v3`). Reply text exists today only for English, Hindi, Telugu and Kannada, so seven languages (Bengali, Gujarati, Malayalam, Marathi, Odia, Punjabi, Tamil) still need it. Every language Bulbul cannot voice is answered in Hindi (decision 10).

## Design decisions
Decisions 1 to 4, 9 and 10 are **Agreed**. Others, if added later, stay Proposed until agreed after brainstorming.

### 1. Session language is separate from detected language
- **Status:** Agreed (user, 2026-12-08)
- **Plain English:** A single doubtful detection cannot flip the conversation to another language.
- **Pseudo-technical:** `if namedLanguage then current = named; else if detected.confident then current = detected.lang; else keep current`

### 2. Mixed speech prefers the Indian language
- **Status:** Agreed (user, 2026-12-08)
- **Plain English:** If Hindi and English are mixed, the reply is in Hindi.
- **Pseudo-technical:** `reply = first non-English lang in detected.langs, else detected.langs[0]; applied only when confident`

### 3. One registry per language
- **Status:** Agreed (user, 2026-12-08)
- **Plain English:** Everything a language needs is listed in one table, so gaps are visible.
- **Pseudo-technical:** `registry[lang] = { sttModel[], templates, voice, intentKeywords, confirmWords, names[], voiced: bool, templated: bool }` (one row for each of the 22 languages and English, so the three tiers and the gaps show in one table)

### 4. Pin recognition when a language is named
- **Status:** Agreed (user, 2026-11-28)
- **Plain English:** Left to detect by itself, Sarvam wrote two spoken Telugu questions in English letters and called them English. Once the user names a language, we tell Sarvam that language. Automatic switching pauses until the user names another one. Reloading the page goes back to auto-detect.
- **Pseudo-technical:** `on named(lang): session = lang; pinned = true; stt reconnects with language_code=<lang>-IN; while pinned, ignore detection`

### 9. Base language from the words, on the server
- **Status:** Agreed (user, 2026-11-28: "if a base language is detected, switch the interface")
- **Plain English:** Tested on 2026-11-28: with automatic language, Sarvam's live speech recognition writes Telugu, Hindi and Kannada speech in English letters and labels it English, with no confidence ("Ee maatra enti?", en-IN). Sarvam's text language identification named all 10 test sentences correctly, including mixed ones, and its transliteration turns them back into Telugu, Hindi or Kannada script, which the request rules understand. Both calls take about 0.6-0.8 s, so they run only while recognition is automatic: once a language is found, recognition is set to it and later questions come back in their own script with no extra calls.
- **Pseudo-technical:** `stream language_code=auto: on transcript.final -> lang, script = text.identify_language(text) (timeout 2 s); if lang in {hi-IN, te-IN, kn-IN} and script == Latn: text = text.transliterate(text, en-IN -> lang); forward {..., text, base_language: lang}. Browser: detectLanguage prefers base_language; on a switch to a non-English language while recognition is automatic: setSpeechLanguage(lang)`

### 10. Hindi reply when a language cannot be voiced
- **Status:** Agreed (user, 2026-12-08: "all the language support that bulbul has and for those languages that cannot be spoken back, let's reply in English"; then "let's keep it Hindi only", confirmed as: Hindi is the fallback). Final form of the same day's decision; the English version was dropped.
- **Plain English:** Sarvam can listen in 22 Indian languages but speak only 10 of them, plus English. Those 11 are fully supported: understood and answered in their own language. A user of any other language is understood and answered in Hindi, and told once, in Hindi, that this is happening. Speech recognition stays on the user's own language, so their next question is still heard correctly.
- **Pseudo-technical:** `replyLang = lang in VOICED ? lang : 'hi'; if replyLang != lang and not told[lang]: say(hindi notice), told[lang] = true; recognition language stays = lang`

## High-level architecture flow
```text
audio -> LID -> LanguageDetection -> LanguagePolicy <- "language named" intent
                                          |
                                   SessionLanguage -> STT model, keywords, templates, voice
```

## Low-level component design
| Component | Responsibility | Interaction |
|---|---|---|
| LanguageIdentifier | wraps the language ID model | returns LanguageDetection |
| LanguagePolicy | pure function applying the switching rules | updates SessionLanguage |
| LanguageRegistry | static data per language | read by STT, router, composer and speech |

## Data contracts
Proposed. A type used by several changes is defined once, in the change that owns it.

```text
LanguageDetection = { langs: BCP47[], scores: number[], confident: bool }
SessionLanguage   = { current: BCP47, lastSpoken: BCP47 }
LanguageEntry     = { lang: BCP47, names: string[], sttModels: string[], voice: string|null, templatesReady: bool }
```

## Tool schemas
```text
lid.identify(audio) -> LanguageDetection
language.apply(SessionLanguage, LanguageDetection, namedLang|null) -> SessionLanguage
```

## Agent flow
transcript -> if it names a language: set it, pin it, reopen speech recognition with it -> else, unless pinned, apply the detection policy -> reply in SessionLanguage.

## Open decisions
- R8: coverage checked for speech-to-text (22 + English) and text-to-speech (10 + English); not yet for the conversational model, language identification and transliteration. Recommendation: the registry (task 1.1) is the coverage table, with a column for each model.
- Answering the 12 languages Bulbul cannot voice (Assamese, Bodo, Dogri, Konkani, Kashmiri, Maithili, Manipuri, Nepali, Sanskrit, Santali, Sindhi, Urdu) in their own language. None is chosen; Hindi stands in (decision 10). Options, all unverified except where noted:
  - Browser voices (`speechSynthesis`, already the fallback in `tts.js`): depends on the device; online voices only with cloud help on.
  - Indic Parler-TTS (AI4Bharat, open source): about 21 languages, all of these 12 except Kashmiri; needs a GPU host; check the license on its Hugging Face page.
  - Bhashini: earlier AI4Bharat voices cover about 13 languages, including Assamese, Bodo and Manipuri, but not Urdu, Nepali, Sanskrit or Maithili; API terms unchecked.
  - Sarvam says Bulbul will grow to 22 languages "in due course"; recheck its docs before each release.
  - Text on screen in the user's language (Sarvam translation); a blind user still hears Hindi.
- R10: the "confident" threshold has no value. Recommendation: set it from test recordings.

- The Hindi notice is spoken at the front of the first answer in one voice request (`state.notice`, joined in `sayText`), so it adds its own playing time but no extra round trip; an emergency or unwell answer goes out without it and the notice waits for the next answer. Cut off before it is heard, it is kept for the next answer.
- Each utterance in automatic mode waits for one or two Sarvam text calls (about 0.6-1.5 s) until a language is found; English speakers keep paying about 0.6 s per question.
- After a switch, recognition is fixed to that language; changing to another Indian language needs the language named.

## Risks
- The seven newly supported languages have reply text, keywords and confirm words with no native-speaker review. Fixed safety and dosage sentences must be exact in each. Mitigation: native-speaker review before the app is shown to users who rely on it; the keyword stems were checked against Wikipedia article titles and Wiktionary entries (heart attack, vertigo, nausea, joined spellings such as শ্বাসকষ্ট, older spellings such as ঔষধ) but still need extending from test recordings. Odia is `od` in Sarvam and the app and `or` in browsers; the browser-voice lookup in `tts.js` now maps it. The Kannada digit-by-digit speech rule (`speech.js`) was never checked for the new voices.
- Hindi as the fallback may be hard to follow for a user whose language is not voiced, such as Kashmiri or Santali speakers. Accepted by the user.
- A language may be unsupported by one of the models. Mitigation: coverage table, and bring gaps to spec review.
