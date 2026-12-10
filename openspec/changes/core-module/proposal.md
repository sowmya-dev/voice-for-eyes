# Proposal: core-module

## Why
The product logic (safety rules, label reading, expiry, conversation and reply text) lives inside the web app. The iOS and Android apps need the same behaviour, and a second or third copy of the safety rules would drift apart.

## What Changes
- The product logic and its screen text move to a new public repository, `Saketh-77/VoAI-core`.
- The pill-count and label-agreement logic that sits in the web camera code moves with it.
- `VoAI-core` publishes versioned releases: a package for the web app and a single script file for mobile apps.
- The logic runs without a browser, and what a host app must supply is documented.
- The web app uses a pinned release instead of its own copy. The app behaves as before.

Not in this change: haptics, the API contract, cloud deploy, iOS or Android code, and any change in behaviour.

## Capabilities

### New Capabilities
- `shared-core`: one copy of the product logic that web, iOS and Android apps can consume by version.

### Modified Capabilities
- `assistant-structure`: the assistant's modules and the browser's shared lists now live in the shared core.

## Impact
- New repository `VoAI-core` with its own tests, CI and releases.
- `web/js/core/` and `web/strings.json` leave this repository; `web/js/io/vision.js`, the web tests and build, `README.md` and `docs/architecture/c4.md` change.
- The web build depends on a GitHub release download.
- A change to product logic now needs a core release and a version bump here.
