# Design: conversational-agent

## Context
Today `web/js/core/intent.js` routes each utterance with keyword lists, and `web/js/core/templates.js` holds every sentence. Anything the lists do not know goes to the unclear-speech steps (`unclearStep` in `web/js/core/assistant.js`), which read the camera and say "I couldn't hear that clearly". The user asked on 2026-11-29 for a natural, two-way conversation run by Sarvam's model, which picks the action. See [`proposal.md`](proposal.md).

Checked on 2026-11-29 with two live calls (no other calls were made): `POST https://api.sarvam.ai/v1/chat/completions` with `model: sarvam-105b-conversations` and OpenAI-style `tools`. From "ee tablet expiry eppudu?" it called `read_medicine {"topic":"expiry"}` in 0.72 s. To "artham ayyindi, thanks" it replied, with no tool, "పర్వాలేదు! ఇంకేదైనా సహాయం కావాలంటే చెప్పండి." ("No problem! Tell me if you need any other help.") in 0.28 s. The installed SDK (`sarvamai` 0.1.50) documents this model for "real-time conversational and voice-agent workloads", with reasoning off.

**As built (2026-11-29):** `POST /api/agent` in `backend/app/agent.py`; the actions and checks in `web/js/core/agent.js`; `hear()` and `words()` in `web/js/core/assistant.js`; `ports.agent` in `web/js/app.js`. Tested with a fake model (web `test/agent.test.js`, backend `tests/test_agent.py`), and each safety point was broken on purpose once to show a test fails (18 in the browser, 6 on the server). Nine more live calls on 2026-11-29, through the real prompts: "artham ayyindi" to the risk question and "sare" to an offer came back as yes; "can you check if this one is still okay to use?" as the expiry; "hello, aap kaise ho?" got a Hindi reply offering help with the strip; each took 0.26-0.49 s. Wording kept the facts and passed the check, but at first it simply read the English draft back, so the prompt now asks for a friend's words and gives one example. With it: "Good news, this medicine is still fine. The expiry is on February 2027, so it is good for about 3 more months." The Telugu wording stayed close to the draft. Later the same day the prompts were changed twice (decision 7): small talk around replies is now asked for, and the model is told never to mention "the draft" after it once opened with "Here is what the draft says." Eleven more live calls checked these: every worded reply kept its facts; the Telugu openings were sometimes odd ("అయ్యో", an exclamation of dismay). Not checked: a full spoken session in the running app, a phone, and Hindi or Kannada wording.

## Design decisions

### 1. Sarvam's conversational model, behind the app server
- **Status:** Agreed (user, 2026-11-29: "that's the whole point we use sarvam model")
- **Plain English:** The app server calls Sarvam's chat model, so the key never reaches the browser, as with speech today. The model made for voice agents is used, with reasoning off, because it answered in under a second. It is on whenever the Sarvam key is set, and can be switched off with `CONVERSATION=rules`, like the other swappable engines.
- **Pseudo-technical:** `POST /api/agent {mode: decide|word, ...} -> httpx POST {SARVAM}/v1/chat/completions {model: sarvam-105b-conversations, messages, tools?, temperature: 0.6, max_tokens: 200} with header api-subscription-key; CONVERSATION in {sarvam, rules}, default sarvam if SARVAM_API_KEY else rules; /api/status.agent = (CONVERSATION == sarvam and key set)`

### 2. The model picks an action with tool calling
- **Status:** Agreed (user, 2026-11-29: "agent should be smart to invoke respective action based on the conversation")
- **Plain English:** The model is given a short list of actions. When the user wants something done, it calls one, and the app runs exactly what the keyword rule for it would have run. So the camera screens, the three requests, memory and the safety rules are unchanged. When the user is just talking, it answers without an action. The server rejects an action or value it does not know, and the app then falls back to the keyword rules.
- **Pseudo-technical:** `decide -> {action: {name, args}} | {say} | {error}; actionToIntent: read_medicine(topic) -> route-equivalent intent; answer_question(yes|no) -> confirm | decline; get_help(kind) -> safety emergency|unwell; set_language(code); app_command(name) -> command(name); describe_surroundings(question) -> scene`

### 3. Facts from the rules, words from the model
- **Status:** Agreed to build (user, 2026-11-29, asked for spec and dev). The boundary below is the agent's recommendation and is flagged for the user's review.
- **Plain English:** The rules still decide what is true and what must be said: they read the label, apply the expiry and safety rules and make a draft. The model then says the draft in its own words, like a person would. Sentences that keep the user safe are not the model's to change: the expired warning, the expiry notices, emergency and unwell help, dosage text and refusals, "consult a doctor or pharmacist", the risk question and the final "ask someone to check". They must appear word for word and in their place. Dosage and safety answers are not sent to the model at all, which keeps the prompt's rule that the cloud never handles them. Everything else is worded: what a medicine is, the expiry and time left, counts, contents, offers, and requests to move the strip.
- **Pseudo-technical:** `words(segments, kind): if !agentOn or kind in {dose, safety} or every segment in MUST_SAY: return render(segments); reply = word({lang, text: lastHeard, draft: render(segments), mustSay: render(MUST_SAY segments), history}); return keepsFacts(draft, reply, mustSay) ? reply : render(segments); MUST_SAY = {warn.expired, notice.week, notice.month, safety.emergency, dial.trying, dial.manual, help.unwell, doctor.now, id.confirm_doctor, dose.*, rec.none, safety.printed, safety.ask, safety.cannot_tell, more.advise, took.ack, risk.question, risk.reask, retry.final, retry.no_expiry, cloud.blocked}`

### 4. Checked before it is spoken
- **Status:** Agreed to build (as decision 3)
- **Plain English:** A model can be wrong with confidence, and a blind user cannot check what they hear. So the app checks every reply. A worded reply must keep exactly the numbers of the draft (none dropped, none added), every date exactly as the draft writes it (so "February" cannot become "March"), and every safety sentence, word for word, with a first safety sentence still first. Otherwise the draft is spoken. A conversational reply must not contain a number the user did not say, the remembered medicine's name, or medical advice. Otherwise it is not spoken, and the keyword rules handle the utterance.
- **Pseudo-technical:** `numbers(t) = digit runs after mapping Devanagari, Telugu and Kannada digits to 0-9; keepsFacts = multiset(numbers(reply)) == multiset(numbers(draft)) and every formatted date of the draft in reply and every mustSay sentence in reply and (draft starts with mustSay[0] -> reply starts with it); safeChat(say, heard) = numbers(say) ⊆ numbers(heard) and !includes(say, label.name) and !isMedicalAdvice(say)`

### 5. What the model is told
- **Status:** Agreed to build (as decision 3)
- **Plain English:** To understand an utterance the model gets the session language, what the app is waiting for, whether a label has been read, and the last 12 turns. It is not given the label's name or dates, so it has nothing to answer a medicine question with except the actions. To word a reply it gets the draft, the safety sentences it must keep, what the user said and the last turns. It is told to speak briefly and warmly, in the session language and its script, and to write numbers as digits.
- **Pseudo-technical:** `decide: messages = [system(DECIDE_PROMPT(lang)), system(situation: waitingFor in {risk, offer:<aspect>, more_text, move_medicine, null}, labelRead: bool), ...history(<=12), user(text)], tools = TOOLS; word: messages = [system(WORD_PROMPT(lang)), ...history(<=12), user("The user said: ...\nDraft: ...\nKeep word for word: ...")]`

### 6. Rules when the model is unavailable, and emergencies first
- **Status:** Agreed (user's safety rules; voice-interaction decision 5)
- **Plain English:** Emergency and unwell words are checked before anything is sent, and help is spoken at once. If the model is off, slow (no reply in 4 seconds), failing, or its reply fails the check, that utterance is handled exactly as before this change, and the next one tries the model again.
- **Pseudo-technical:** `hear: command? -> command; urgent(route(text))? -> answer; decision = agentOn ? await decide(...) (timeout 4 s, error -> null) : null; intent = fromDecision(decision) ?? route(text)`

### 7. Casual and on point
- **Status:** Agreed (user, 2026-11-29: "conversation feels too formal every SINGLE time", then "JUST ASK on point, ANSWER on point")
- **Plain English:** The wording went through three versions on 2026-11-29. Plain replies were asked for first; then the user said "I WANT THAT" to a reply with an introduction and a follow-up, and openings and closings were added ("Here is what it says. ... I hope that helps you out."). In use, that felt formal every single time. So now the model gives just the answer, casually, in everyday words, the way a friend would ("It's good till February 2027, about 3 more months."), with no opening, closing or formal phrase, and asks only short, direct questions. Acknowledgements get a few casual words. The fallback sentences are short too ("Okay."). Safety and dosage sentences are unchanged and still word for word.
- **Pseudo-technical:** `WORD_PROMPT: "just the answer, casually, everyday words, contractions; no opening, no closing, no formal phrases (e.g. 'Here is what it says', 'I hope that helps', 'Please note')"; DECIDE_PROMPT: "short and casual; one short direct question only when you need an answer"; templates ack = offer.declined = "Okay."`

### 8. Replies crafted from the metadata mesh
- **Status:** Agreed (user, 2026-11-29: "There should be a metadata mesh that takes into account ALL fields read and store in mem, AND craft the responses using these.")
- **Plain English:** Everything read from the strip is now kept as a mesh of entries (medicine-label-reading decision 9) for the session. The model words each reply with that mesh in hand, so it can answer "how much is it?" or "when was it made?" from what is printed even when the rules' draft could not match the question, and can add a printed detail that fits. The check still holds it to the facts: every number and date of the draft must stay, and any number or date it adds must be in the mesh, as printed. To understand an utterance it sees only the labels of the entries, not their values, so it still cannot answer a medicine question without the rules, and the expired warning and dosage rules still decide what must be said.
- **Pseudo-technical:** `word request: mesh = ["{label}: {value}", ...] (<= 40, each <= 120 chars); keepsFacts(draft, reply, {mustSay, dates, allowed: numbers(mesh)}): numbers(draft) ⊆ numbers(reply) ⊆ numbers(draft) ∪ allowed; decide request: entryLabels = [label, ...] (<= 40)`

## High-level architecture flow
```text
speech -> transcript -> command? -> emergency words? -> help at once
                     -> /api/agent decide (text, language, waiting for, label read?, last 12 turns)
                          -> action -> the same steps as the keyword intent -> rules -> draft
                          -> talk   -> check -> speak
                          -> none / slow / failed check -> keyword rules (today's path)
draft -> safety or dosage? -> spoken as it is
      -> otherwise /api/agent word (draft, sentences to keep) -> check -> speak (or the draft)
```

## Low-level component design
| Component | Responsibility | Interaction |
|---|---|---|
| `agent()` in `backend/app/agent.py` | Builds the prompts and tools, calls Sarvam, validates the action, limits input size and rate | `POST /api/agent` |
| `ports.agent` in `web/js/app.js` | `decide(request)` and `word(request)`, each returning null on any failure | set when `/api/status.agent` is true |
| `hear()` in `web/js/core/assistant.js` | Emergency words first, then the model's decision, else the keyword rules | runs actions through the existing intent paths |
| `words()` in `web/js/core/assistant.js` | Model wording for everything spoken except safety and dosage, with the check | used by `deliver`, `prompt` and `speak` |
| `web/js/core/agent.js` | The action-to-intent map and the checks (`keepsFacts`, `safeChat`, `numbers`) | plain functions, tested on their own |

## Data contracts
```text
AgentDecideRequest = { mode: 'decide', lang: 'en'|'hi'|'te'|'kn', text: string (<= 500),
                       waitingFor: 'risk'|'offer'|'more_text'|'move_medicine'|null, offer?: 'all'|'expiry'|'count'|'dose',
                       labelRead: bool, history: Turn[] (<= 12) }
AgentWordRequest   = { mode: 'word', lang, text: string (<= 500), draft: string (<= 1500), mustSay: string[] (<= 6), history: Turn[] (<= 12) }
Turn               = { role: 'user'|'assistant', text: string (<= 500) }
AgentReply         = { action: { name: ToolName, args: object } } | { say: string } | { error: 'off'|'key_not_set'|'rate_limited'|'unavailable'|'bad_action' }
```

## Tool schemas
```text
read_medicine(topic: 'identify'|'expiry'|'dosage'|'count'|'composition'|'description'|'read_all'|'nutrition'|'warnings'|'which_to_take'|'took_one'|'took_more')
answer_question(answer: 'yes'|'no')                   the user's answer to what the app asked (an offer, "go on?", the risk question)
get_help(kind: 'emergency'|'unwell')
set_language(language: 'en'|'hi'|'te'|'kn')
app_command(command: 'start_over'|'back'|'later'|'continue'|'take_photo'|'open_settings'|'next')
describe_surroundings(question: string)
```

## Agent flow
utterance -> command or emergency words handled at once -> decide -> (action -> existing path -> rules -> draft -> word unless safety or dosage -> check -> speak) | (talk -> check -> speak; with an offer waiting it is closed, with the risk question waiting the question is asked again, while waiting for a move the label is read again afterwards) | (nothing usable -> keyword rules).

## Open decisions
- The boundary in decision 3 (the model never words dosage and safety answers; it words everything else) is the agent's recommendation. The user may want the model to word more, or less.
- Cost and credits: every utterance makes one or two Sarvam chat calls. Sarvam ran out of credits once on 2026-11-28. Price per call is not checked.
- Speed on a phone over mobile data is not measured; only two calls from a laptop were.
- The model may write a number as a word ("five"), which the number check cannot see. It is told to write digits; whether it always does is not measured.
- General knowledge questions are now answered by Sarvam in the conversation, without the cloud-help switch in Settings that guards OpenRouter. Surroundings still go through OpenRouter and that switch.

## Risks
- The model may misjudge an action, for example take "is it okay to take two?" as an acknowledgement. Mitigation: dosage words and emergency words keep their keyword checks; a wrong action still runs the full safety rules.
- Replies are less predictable than fixed sentences, so tests check the behaviour with fake model replies, not exact live wording. The Hindi, Telugu and Kannada wording is the model's own and has had no native-speaker review.
- A turn now waits for one or two network calls. The 4-second limit bounds each one, after which the fixed sentence is used.
