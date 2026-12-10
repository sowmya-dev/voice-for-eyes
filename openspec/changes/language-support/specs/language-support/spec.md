# Spec Delta

## Purpose
Lets users speak and hear any supported language, including accented and mixed speech.

## ADDED Requirements

### Requirement: Spoken language identification
When asked to detect the language, the server SHALL identify the base language of each finished utterance from its words, including speech mixed with English, and send it with the transcript. English-letter speech in a language the app has reply text for SHALL be turned into that language's own script. When identification fails or takes longer than 2 seconds, the transcript SHALL be sent as it was recognised.

#### Scenario: Telugu in English letters
- **WHEN** an utterance recognised as "Ee tablet expiry eppudu?" is finished
- **THEN** the transcript arrives with `te-IN` as the base language and in Telugu script

#### Scenario: Language without reply text
- **WHEN** the identified language has no reply text
- **THEN** the base language is sent and the words are left as they are

#### Scenario: Identification unavailable
- **WHEN** identification fails or takes longer than 2 seconds
- **THEN** the transcript arrives as recognised, with no base language
