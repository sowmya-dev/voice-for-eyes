# Spec Delta

## Purpose
Lets users speak and hear any supported language, including accented and mixed speech.

## ADDED Requirements

### Requirement: Supported languages
The system SHALL understand all 22 scheduled Indian languages and English, including regional accents and code-mixed speech, and SHALL answer in every language Sarvam's text-to-speech can voice: Bengali, Gujarati, Hindi, Kannada, Malayalam, Marathi, Odia, Punjabi, Tamil, Telugu and English. A language it cannot voice SHALL be answered in Hindi.

#### Scenario: Code-mixed question
- **WHEN** the user mixes an Indian language with English in one utterance
- **THEN** the system understands the utterance

#### Scenario: Voiced language
- **WHEN** the user speaks Tamil
- **THEN** the system understands the question and answers in Tamil

#### Scenario: Understood language with no voice
- **WHEN** the user speaks a language that text-to-speech cannot voice, such as Urdu
- **THEN** the system understands the question and answers in Hindi, and says once in Hindi that it is answering in Hindi

### Requirement: Language detection and switching
Until the user names a language, the system SHALL identify the base language of every utterance from its words, including speech mixed with English such as Telugu with English or Hindi with English, because auto-detecting speech recognition writes Indian languages in English letters and labels them English. When a supported base language is identified with confidence, the system SHALL switch the session language (the interface, the replies and speech recognition) before replying, including on the first utterance from the landing screen. Speech in English letters SHALL be turned into the identified language's own script before the request is understood. A base language that cannot be voiced (see Supported languages) SHALL be answered in Hindi.

#### Scenario: Confident detection
- **WHEN** a different language is detected with confidence
- **THEN** the session switches to that language

#### Scenario: Uncertain detection
- **WHEN** a different language is detected without confidence
- **THEN** the session language is retained

#### Scenario: First Telugu question from the landing screen
- **WHEN** the user's first words on the landing screen are "Ee maatra enti?"
- **THEN** the reading screen, the reply and later speech recognition are in Telugu

#### Scenario: Telugu mixed with English
- **WHEN** the user says "Ee tablet expiry eppudu?"
- **THEN** the session switches to Telugu and the request is understood as an expiry question

#### Scenario: Hindi mixed with English
- **WHEN** the user says "is tablet ki expiry kab hai"
- **THEN** the session switches to Hindi and the request is understood as an expiry question

#### Scenario: Identification unavailable
- **WHEN** language identification fails or takes longer than 2 seconds
- **THEN** the utterance is handled in the current session language

#### Scenario: Language already named
- **WHEN** the user has named a language and later speech looks like another language
- **THEN** the session language does not change until the user names another one

### Requirement: Explicit language change
When the user says the name of a supported language, the system SHALL change the session language to it and SHALL set speech recognition to that language until the user names another.

#### Scenario: Language named
- **WHEN** the user says the name of a supported language
- **THEN** the session changes to that language

#### Scenario: Recognition follows
- **WHEN** the user has named Telugu
- **THEN** speech recognition is reopened with te-IN, and the next questions are written in Telugu script

#### Scenario: Named while auto-detecting
- **WHEN** auto-detection writes the request in English letters or in the language itself, such as "Telugulo matladu" or "తెలుగులో మాట్లాడు", including a single word with an added ending such as "Kannadaka"
- **THEN** the session changes to Telugu

### Requirement: Reply language
The system SHALL reply in the spoken language, preferring the Indian language for mixed speech, and SHALL use the last spoken language when there is no voice input. When the spoken language cannot be voiced, the system SHALL reply in Hindi.

#### Scenario: Mixed speech
- **WHEN** the user mixes Hindi and English
- **THEN** the reply is in Hindi

#### Scenario: No voice input
- **WHEN** the system must speak without a current utterance
- **THEN** it uses the last spoken language

#### Scenario: Language without a voice
- **WHEN** the spoken language is Assamese and no Assamese voice exists
- **THEN** the reply is in Hindi, and the user is told so once

### Requirement: Language drives processing
The identified language SHALL select the speech-to-text model, response templates and voice. A language with no voice SHALL use Hindi's templates and voice, while speech recognition stays on the user's language.

#### Scenario: Kannada utterance
- **WHEN** the session language becomes Kannada
- **THEN** Kannada speech recognition, response templates and voice are used

#### Scenario: Hindi stands in
- **WHEN** the session language is one that has no voice, such as Maithili
- **THEN** speech recognition stays on Maithili and the reply templates and voice are Hindi's
