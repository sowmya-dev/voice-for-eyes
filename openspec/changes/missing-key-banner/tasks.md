# Tasks

One task per requirement. Spikes and review gates are in `design.md`, not here.

## 1. missing-key-banner

- [x] 1.1 [Requirement: Key status] Add `keys` and `countKey` to `/api/status` and default them in the browser, with tests. Verify: "No keys", "Key set, value hidden", "Count key follows the detector", "Server unreachable". (Reopened 2026-12-07 by vision-model-pill-count: the `countKey` part.)
- [x] 1.2 [Requirement: Missing key banner] Report each keyed step through `ports.using`, show the banner with its strings in all four languages, and style it, with tests. Verify: "Label read without the Vision key", "Count without the Roboflow key", "Count with the vision model and no OpenRouter key", "Surroundings without the cloud key", "General question without the cloud key", "Microphone without the speech key", "Request without the speech key", "Several steps in one request", "Step while the banner shows", "All keys set", "Screen reader", "Reduced motion", "Other language".
