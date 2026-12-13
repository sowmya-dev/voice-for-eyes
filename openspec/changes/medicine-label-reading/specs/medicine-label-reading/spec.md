# Spec Delta

## Purpose
Answers questions about medicines and food from printed labels in short spoken replies.

## ADDED Requirements

### Requirement: Voice for replies
The web app SHALL speak each reply with Sarvam text-to-speech through the app server. When Sarvam cannot be used, it SHALL use only a browser voice for that language: an on-device voice, or an online voice only while cloud help is on. With no such voice, it SHALL keep the answer on screen, play a warning sound and show that the answer could not be spoken.

#### Scenario: Spoken reply
- **WHEN** an answer is ready and Sarvam can be used
- **THEN** it is spoken with Sarvam's voice for that language

#### Scenario: Lively voice
- **WHEN** a reply is spoken with Sarvam
- **THEN** the voice varies as a person's does, and medicine strengths are still said correctly

#### Scenario: Sarvam unavailable
- **WHEN** Sarvam cannot be used and the device has its own voice for the language
- **THEN** the answer is spoken with that on-device voice

#### Scenario: No online browser voice while cloud help is off
- **WHEN** Sarvam cannot be used, cloud help is off and the only browser voice for the language is online
- **THEN** no browser voice is used, so the reply text does not reach an online voice service

#### Scenario: No voice at all
- **WHEN** no permitted voice can speak the language
- **THEN** a warning sound plays and the screen shows that the answer could not be spoken

#### Scenario: Speech key stays on the server
- **WHEN** a reply is spoken
- **THEN** the browser sends the reply text to the app server only, and never receives the Sarvam key

#### Scenario: Stopped by the user
- **WHEN** the user interrupts while a reply is being fetched or played
- **THEN** it stops, fading out if it is playing Sarvam audio, and is not played later

#### Scenario: No wait between parts
- **WHEN** a reply starts with a sentence fetched in advance, or the risk question follows an answer
- **THEN** that sentence plays at once, and anything after it is fetched while it plays
