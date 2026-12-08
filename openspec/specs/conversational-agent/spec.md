# conversational-agent Specification

## Purpose

Lets the user talk to the app like to a person, while medicine facts and safety stay with the label and the rules.

## Requirements

### Requirement: Understood by the model
When the conversation agent is available, the system SHALL send each utterance that is not an exact command and not an emergency to Sarvam's conversational model, together with the session language, what the app is waiting for (the answer to the risk question, an answer to an offer, the medicine to be moved) and the last turns of the conversation, so that follow-ups and mixed-language speech are understood in context. The model SHALL either reply in the conversation or call one of the app's actions. When the request is unclear, it SHALL ask the user a short question instead of guessing.

#### Scenario: Mixed language
- **WHEN** the user says "ee tablet expiry eppudu?"
- **THEN** the expiry of the medicine in front of the camera is looked up and the answer is in Telugu

#### Scenario: Follow-up in context
- **WHEN** the user asked what the tablet is and then says "and how long is it good for?"
- **THEN** the expiry is looked up, without the user naming the medicine again

#### Scenario: Asked for the name
- **WHEN** the user asks "What is the name of the tablet?" after asking about its expiry
- **THEN** what the medicine is, is told from the remembered label

#### Scenario: Asks back
- **WHEN** the user says something that could mean more than one action
- **THEN** the system asks a short question to find out which one, and runs no action

### Requirement: Actions chosen by the model
The model SHALL act only through these actions: read the medicine (what it is, expiry, dosage, how many are left, what it contains, a description, everything printed, nutrition, warnings or safety, which medicine to take, a tablet taken, another one taken, or any other printed detail, named in the user's words; about the medicine in front of the camera or one shown earlier, named as listed; or which medicine shown matches a date the user gives), answer the app's question (yes or no), get help (emergency or unwell), change the language, run a command (start over, back, later, continue, take a photo, open settings, next) and describe the surroundings. Each action SHALL run the same steps as the matching keyword intent, so screens, retries, memory and the safety rules behave the same whichever way an action was chosen. An action the app does not know, or with values it does not accept, SHALL be ignored and the keyword rules used.

#### Scenario: Action from free speech
- **WHEN** the user says "can you check if this one is still okay to use?"
- **THEN** the expiry answer is given, with the expired warning first if it has expired

#### Scenario: Printed detail
- **WHEN** the user says "how much does this strip cost?"
- **THEN** the printed-detail action is called with what was asked, and the M.R.P. printed on the strip is given

#### Scenario: Earlier medicine
- **WHEN** the user says "and the first one I showed you, is that still okay?" after showing Spasmonil and then Okacet
- **THEN** the action names Spasmonil, and Spasmonil's expiry is given from what was kept

#### Scenario: Command in a sentence
- **WHEN** the user says "let's begin again from the start"
- **THEN** the session starts over

#### Scenario: Language asked for
- **WHEN** the user says "can you talk to me in Hindi?"
- **THEN** the session language becomes Hindi

#### Scenario: Unknown action
- **WHEN** the model calls an action that does not exist
- **THEN** the utterance is handled by the keyword rules

### Requirement: Natural replies around fixed facts
When the agent is available, the system SHALL have the model word what it says, naturally and in the session language, from the draft the rules produce. The model SHALL be given the metadata mesh: every entry read from the remembered strip (each printed label with its value). It SHALL keep every number and date of the draft, and MAY add, as printed, any entry of the mesh that answers what the user asked; it SHALL add no number or date that is in neither the draft nor the mesh. Medicine facts SHALL come only from the label actions. Safety sentences (the expired warning and expiry notices, the emergency and unwell instructions, dosage text and refusals, "please consult a doctor or pharmacist", the risk question and the final "ask someone to check" message) SHALL be spoken word for word and in their place, and dosage and safety answers SHALL NOT be reworded at all. Replies SHALL be casual and to the point, the way a friend talks: the answer itself, in everyday words, with no formal phrases and no opening or closing around it.

#### Scenario: Natural expiry answer
- **WHEN** the medicine expires in 5 months and the user asks when it expires
- **THEN** the reply is worded by the model and contains the expiry date and the 5 months, and no other number

#### Scenario: On point
- **WHEN** the model is asked to word an answer
- **THEN** it is told to give just the answer, casually, with no opening, closing or formal phrase

#### Scenario: Answer from the mesh
- **WHEN** the user asks "how much is it?" and the mesh holds "MRP 210.00" but the draft says it is not found
- **THEN** the model may say the price is 210.00 as printed, and nothing that is not in the mesh

#### Scenario: Warning word for word
- **WHEN** the medicine has expired
- **THEN** "Warning: this has expired. Please do not take it." is spoken exactly, before anything else

#### Scenario: Dosage word for word
- **WHEN** the user asks for the dosage
- **THEN** the answer is spoken exactly as the rules give it, with no model wording

#### Scenario: Expiry not found
- **WHEN** no expiry date is found on the strip
- **THEN** the reply says the expiry date is not found, and never that it cannot read it

### Requirement: Conversation like a person
When the agent is available, the system SHALL answer, as a person would, acknowledgements ("understood", "artham ayyindi", "sare", "hn", "theek hai"), greetings, thanks, "how are you", "who are you" or "what can you do", and goodbyes the way a person would, in the session language, without reading the label and without saying it could not hear. Its replies SHALL be short and casual, and a question to the user SHALL be one short, direct question, asked only when it needs an answer. What it says in the conversation SHALL contain no medicine fact and no medical advice. With an offer waiting, agreement SHALL count as yes and a plain acknowledgement SHALL close the offer; with the risk question waiting, a word of understanding SHALL confirm it; while the app waits for the medicine to be moved, it SHALL reply and then read the label again.

#### Scenario: Acknowledged
- **WHEN** after an answer that offers nothing more, the user says "artham ayyindi"
- **THEN** the system acknowledges it in a few casual words in Telugu, without reading the label

#### Scenario: Small talk
- **WHEN** the user says "hello, how are you?"
- **THEN** the system answers like a person and says what it can help with, without reading the label

#### Scenario: Agreeing to an offer
- **WHEN** the system has asked "Do you want to know the expiry date?" and the user says "sare"
- **THEN** the expiry is told

#### Scenario: Understanding the risk
- **WHEN** the system has asked "Do you understand the risk?" and the user says "artham ayyindi"
- **THEN** the risk is confirmed and the warning is not repeated

#### Scenario: Talking while the strip is moved
- **WHEN** the system has asked the user to move the medicine and the user says "okay, thank you"
- **THEN** the system replies and then reads the label again

### Requirement: Checked before it is spoken
The system SHALL check every model reply before it is spoken. A worded reply that drops or changes a number or date of the draft, adds a number, or leaves out or changes a safety sentence SHALL be replaced by the draft. A conversational reply that contains a number the user did not say, the name of the remembered medicine, or medical advice SHALL NOT be spoken; the keyword rules SHALL handle the utterance instead.

#### Scenario: Made-up number
- **WHEN** the model words "The expiry is on February 2027" as "It is good until March 2027"
- **THEN** the draft is spoken instead

#### Scenario: Safety sentence changed
- **WHEN** the model leaves out "Please do not take it." from an expired answer
- **THEN** the draft is spoken instead

#### Scenario: Medicine fact in small talk
- **WHEN** the model answers small talk with the remembered medicine's name or a dose
- **THEN** that reply is not spoken, and the keyword rules handle the utterance

### Requirement: Rules when the model is unavailable
When there is no Sarvam key, no network, an error, or no reply within a few seconds, the system SHALL use the keyword rules and fixed sentences for that utterance, and SHALL try the model again on the next one. The conversation agent SHALL be switched with `CONVERSATION=sarvam` or `rules`, defaulting to `sarvam` when the Sarvam key is set.

#### Scenario: No key
- **WHEN** no Sarvam key is set
- **THEN** every utterance is handled by the keyword rules, as before this change

#### Scenario: Too slow
- **WHEN** the model does not reply in time
- **THEN** the keyword rules handle the utterance and the fixed sentence is spoken

#### Scenario: Switched off
- **WHEN** `CONVERSATION=rules` is set
- **THEN** the model is never called

### Requirement: Emergencies before the model
Emergency and unwell words SHALL be recognised by the keyword rules before the model is called, and the help instruction SHALL be spoken without waiting for it. The model's get-help action SHALL catch what the keywords miss.

#### Scenario: Cannot breathe
- **WHEN** the user says "I can't breathe"
- **THEN** the 108 instruction is given and the model is not called first

#### Scenario: Missed by the keywords
- **WHEN** the user describes feeling unwell in words the keyword rules do not know, and the model calls get help
- **THEN** the help instruction is given

### Requirement: What goes to Sarvam
The system SHALL send Sarvam only the text of the utterance, the session language, what the app is waiting for, whether a label has been read and the labels of its entries, the names of the medicines shown in the session, the last 12 turns of the conversation, and, when a reply is worded, the app's draft and the mesh of entries read. It SHALL NOT send pictures, and when asking the model to understand an utterance it SHALL send the labels of the entries read (such as "Batch No.", "Expiry Date") but not their values, beyond what was already said aloud in the conversation, so the model knows what can be asked but has no facts of its own to answer a medicine question with.

#### Scenario: No picture
- **WHEN** the model is asked to understand an utterance or word a reply
- **THEN** the request carries no image

#### Scenario: No label fields for understanding
- **WHEN** a label has been read and the user asks something
- **THEN** the request to understand it carries the labels of the entries read, but not the name, the dates or any value
