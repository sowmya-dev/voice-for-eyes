# Tasks

## 1. VoAI-core
- [x] 1.1 [Requirement: Core logic in its own repository] Create `Saketh-77/VoAI-core` with the core modules, `strings.json`, the core tests and the reading rules from `io/vision.js`. Verify scenarios "Tests pass alone", "Behaviour unchanged by the move" and "Camera readings combined in the core".
- [x] 1.2 [Requirement: Assistant in separate modules] Move the module-size check with the modules. Verify scenarios "Behaviour unchanged" and "Smaller modules".
- [x] 1.3 [Requirement: Core runs without a browser] Add the browser-name test, `index.js` and the single-file build, and run the file in JavaScriptCore. Verify scenarios "No browser APIs", "Runs in JavaScriptCore" and "Every language in one file".
- [x] 1.4 [Requirement: Documented host contract] Write `docs/host-ports.md`, export the stand-in host as `testing.js` and test that every host function is listed. Verify scenarios "Every host function listed" and "Stand-in host available".
- [x] 1.5 [Requirement: Versioned releases] Add CI and the release workflow, then tag `v1.0.0`. Verify scenarios "Tagged release", "Failing tests" and "Reused by another client".

## 2. voice-for-eyes
- [x] 2.1 [Requirement: Web app uses a pinned release] Depend on the `v1.0.0` package, remove `web/js/core/` and `web/strings.json`, and update imports, the build, `README.md` and `docs/architecture/c4.md`. Verify scenarios "Web unchanged", "Hands-on check", "One copy" and "Version is explicit".
- [x] 2.2 [Requirement: Shared lists agree] Point the agreement tests at the pinned package. Verify scenarios "Languages", "Actions and topics" and "Medical words".
