# Spec Delta

## Purpose
Keeps the context of the current session for follow-ups without storing it permanently.

## ADDED Requirements

### Requirement: RAM-only session memory
The system SHALL keep the last label and a queue of questions and answers in RAM only.

#### Scenario: App closed
- **WHEN** the app process ends
- **THEN** no label, question or answer from the session remains stored in session memory

### Requirement: Replay repeated questions
The system SHALL replay the previous answer when a question is repeated about the same label.

#### Scenario: Same label
- **WHEN** the user repeats a question about the same label
- **THEN** the previous answer is replayed

#### Scenario: Different label
- **WHEN** the user repeats a question about a different label
- **THEN** a new answer is produced from the new label

### Requirement: Label gathered across reads
While the user is asking about one strip, the system SHALL combine what each read accepts (name, expiry, ingredient, printed dosage, printed pack count) into one remembered label, keeping the first accepted value of each field, and SHALL treat the label as complete once the combined label has the name and the expiry. If a read accepts a different name or a different expiry from the remembered one, or a fresh count differs from the remembered count when the user has not said they took a tablet, the system SHALL treat it as a different strip, drop the remembered label and start again from that read. Nothing about the earlier strip SHALL be carried into what follows: not its fields or count, not what was already told or offered about it, and not the earlier conversation the conversation agent is given. The first answer about the new strip SHALL say that it is a different strip, and later answers SHALL talk about that strip only.

#### Scenario: Name then expiry
- **WHEN** one read gives only the name and a later read, after the strip is turned, gives only the expiry
- **THEN** the label is complete and the question is answered without another request to move the strip

#### Scenario: Different strip
- **WHEN** a later read gives a different medicine name
- **THEN** the earlier fields are dropped and only the new read is used

#### Scenario: Same name, different expiry
- **WHEN** a later read gives the same name but a different expiry, such as an expired strip of the same medicine
- **THEN** the earlier fields are dropped and the new expiry, with its warning, is used

#### Scenario: Different count
- **WHEN** 6 tablets were counted, the user has not said they took one, and a new count of the same name and expiry gives 9
- **THEN** it is treated as a different strip and 9 is given

#### Scenario: Tablet taken is not a different strip
- **WHEN** the user said they took a tablet and the next count is one less
- **THEN** the strip is the same and the conversation about it carries on

#### Scenario: Nothing carried over
- **WHEN** the user switches from Dolo 650 to Crocin
- **THEN** nothing about Dolo 650 is told, offered or given to the conversation agent, and an offer can again be made about Crocin's expiry

#### Scenario: Said once
- **WHEN** the first answer about the new strip is given
- **THEN** it says that this is a different strip, after any expired warning, and later answers do not repeat it

### Requirement: Answer from the remembered label
After a label is complete, the system SHALL answer medicine questions (expiry, dosage, purpose, count) from the remembered label without asking the user to hold the strip again, until the user says "start over". For every medicine question (what it is, the expiry, the dosage, what it contains, a description), except a "yes" to an offer it has just made, the system SHALL take one look at the camera, with no request to move the strip: if it finds a different name or expiry, that strip replaces the remembered one; otherwise the answer comes from the remembered label, with no request to move the strip.

#### Scenario: Follow-up question
- **WHEN** the label has been read and the user asks "When does it expire?" about the same strip
- **THEN** the system takes one look, finds the same strip, and answers from the remembered label without asking to move the strip

#### Scenario: Different strip, then the expiry
- **WHEN** the user was told about Dolo 650, then shows Crocin and asks "When does it expire?"
- **THEN** Crocin's expiry is given, as a different strip, and never Dolo 650's

#### Scenario: New tablet
- **WHEN** the user asks "What is this tablet?" while showing a different strip
- **THEN** the new label replaces the remembered one

#### Scenario: Same tablet asked again
- **WHEN** the user asks "What is this tablet?" and the look finds nothing new
- **THEN** the answer comes from the remembered label and the user is not asked to move the strip

#### Scenario: Start over
- **WHEN** the user says "start over"
- **THEN** the remembered label is forgotten

#### Scenario: Long pause
- **WHEN** the user asks about the expiry 20 minutes after the label was read
- **THEN** the answer comes from the remembered label

### Requirement: Count gathered with the label
When a strip model is configured, the system SHALL count the visible tablets once, in the background, after a label becomes complete, keep the count with the remembered label, and answer a count question from it, after counting once more to see whether the strip has changed (the remembered count is used when that count fails). The background count SHALL be tried once for a strip and not again after later answers about it; it SHALL be tried again only when the user says they took a tablet, asks for the count, or shows a different strip. The system SHALL forget the count when the user says they took a tablet.

#### Scenario: Count remembered
- **WHEN** the label was read, the count was accepted, and the user asks "How many are left?"
- **THEN** the remembered count is given without reading the label again or asking the user to move the strip

#### Scenario: No recount after each answer
- **WHEN** the background count found nothing and the user asks two more questions about the same strip
- **THEN** the strip model is not called again

#### Scenario: Tablet taken
- **WHEN** the user says they took a tablet
- **THEN** the remembered count is forgotten and the next count question reads the camera

### Requirement: Medicines shown earlier
The system SHALL keep every medicine shown in the session, each with everything read from it (its entries, dates and count), until the user says "start over". When the user names a medicine shown earlier that is not the one in front of the camera, the system SHALL answer about it from what was kept, without reading the camera, through the same safety rules, saying which medicine the answer is about. When the user asks about a date ("which one expires in March 2027?", "the one made in 2024"), the system SHALL answer with the medicine or medicines shown whose expiry or manufacturing date matches, or say that none does. When asked which medicines were shown, it SHALL name them. When the user names a medicine that was not shown, the system SHALL say it has not seen it in this session.

#### Scenario: Earlier medicine by name
- **WHEN** the user showed Spasmonil, then Okacet, and while holding Okacet asks "When does the Spasmonil expire?"
- **THEN** Spasmonil's expiry is given from what was kept, and the camera is not read

#### Scenario: Earlier medicine, expired
- **WHEN** the medicine named earlier has expired
- **THEN** the expired warning is given first, as for any answer

#### Scenario: Asked by date
- **WHEN** the user showed Spasmonil (expiry November 2027) and Okacet (expiry March 2029) and asks "which one expires in 2029?"
- **THEN** the system says Okacet

#### Scenario: No match for the date
- **WHEN** no medicine shown has a date that matches
- **THEN** the system says none of the medicines shown matches

#### Scenario: Which medicines were shown
- **WHEN** the user asks "what medicines have I shown you?"
- **THEN** the system names every medicine shown in the session

#### Scenario: Not shown
- **WHEN** the user asks about Crocin and no Crocin was shown in the session
- **THEN** the system says it has not seen Crocin in this session

#### Scenario: Forgotten on start over
- **WHEN** the user says "start over" and then asks about a medicine shown before
- **THEN** the system says it has not seen it

### Requirement: Session state kept and shown
The system SHALL keep everything it has learnt and answered in the session (the label fields, the count, and each question with its answer) until the user says "start over", and SHALL show every known label field and the count on the card of each medicine answer.

#### Scenario: Card keeps the count
- **WHEN** the count was answered and the user then asks about the expiry
- **THEN** the expiry answer's card still shows the count

#### Scenario: Start over clears the state
- **WHEN** the user says "start over"
- **THEN** the label, the count and the answers are forgotten

### Requirement: Follow-up general questions
For a general question, the system SHALL send the last 4 general questions and answers of the session as context, so a follow-up such as "and who was his wife?" is understood. Medicine questions and answers SHALL NOT be sent.

#### Scenario: Follow-up on a general answer
- **WHEN** the user asks "Who is Gandhi?" and then "Where was he born?"
- **THEN** the second request carries the first question and answer as context

#### Scenario: No medicine context
- **WHEN** a medicine answer was given before a general question
- **THEN** the medicine question and answer are not in the context sent
