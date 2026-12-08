# Proposal: react-ui

## Why
The user requires the web interface to be written in React (issue #42). The screens are drawn by hand today (`web/js/ui/render.js`), which was chosen "for now" in `ui-screens`. The app must still load and run well on low-bandwidth networks, so the move must not make the first load heavier.

## What Changes
- Every screen, the header, the navigation line and the camera buttons become React components with the same text, buttons and behaviour as today.
- Screen state is held in a Redux Toolkit store fed from the assistant's `View`.
- The camera preview, the screen-reader live regions and the camera overlay stay outside React.
- The app's own JavaScript is built as one minified bundle. Its first-load size, gzipped, is checked against a budget set at today's size.
- The components follow React lint rules (hooks, accessibility) and have component tests.

## Capabilities

### New Capabilities
- `react-ui`: see [`specs/react-ui/spec.md`](specs/react-ui/spec.md).

### Modified Capabilities
None. `ui-screens` is not archived yet, so its screens are unchanged in behaviour; only its decision 2 (how they are drawn) changes, in its `design.md`.

## Impact
`web/` only: `index.html`, `build.js`, `js/app.js`, `js/ui/`, tests, `package.json`, CI. nginx and the backend do not change. Serving changes for low bandwidth are issue #43. Source mapping: [`openspec/traceability.md`](../../traceability.md).
