# Tasks

One task per requirement. Spikes and review gates are in `design.md`, not here.

## 1. language-support

- [x] 1.1 [Requirement: Supported languages] Build the language registry with a row for each of the 22 languages and English, marking each as understood, voiced and templated, and write the reply text for the seven voiced languages that lack it. Verify: "Code-mixed question", "Voiced language", "Understood language with no voice".
- [x] 1.2 [Requirement: Language detection and switching] Identify the base language from the words on the server, turn English letters into the native script, switch interface, replies and recognition, with tests. Verify: "Confident detection", "Uncertain detection", "First Telugu question from the landing screen", "Telugu mixed with English", "Hindi mixed with English", "Identification unavailable", "Language already named".
- [x] 1.3 [Requirement: Explicit language change] Switch language when a language name is spoken and set speech recognition to it, with tests. Verify: "Language named", "Recognition follows", "Named while auto-detecting".
- [x] 1.4 [Requirement: Reply language] Implement reply-language selection, with Hindi when the spoken language cannot be voiced. Verify: "Mixed speech", "No voice input", "Language without a voice".
- [x] 1.5 [Requirement: Language drives processing] Select recognition model, templates and voice from the session language, with Hindi standing in when a language has no voice. Verify: "Kannada utterance", "Hindi stands in".
