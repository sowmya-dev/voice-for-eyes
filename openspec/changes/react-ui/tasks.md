# Tasks

One task per requirement. Spikes and review gates are in `design.md`, not here.

## 1. react-ui

- [x] 1.1 [Requirement: Screens are React components] Port the header, all screens, notices, navigation line and camera buttons to React components with an error boundary and lint rules, and add component tests. Verify: "Same screens as before", "Buttons send their action", "Text is never markup", "A component fails", "Lint rules".
- [x] 1.2 [Requirement: Screen state in a store] Add the Redux Toolkit store, publish from `app.js`, read with selectors, and restore focus after a redraw. Verify: "A published View is drawn", "Device code stays free of React", "Focus is kept".
- [x] 1.3 [Requirement: Camera and announcements stay outside React] Move the preview, live regions, key banner and overlay into an imperative shell that follows the store. Verify: "Preview survives screen changes", "Answer announced once", "Overlay follows the View".
- [x] 1.4 [Requirement: First-load budget] Bundle and minify the app code with esbuild for production, fail the build when the gzipped first load passes the recorded budget. Verify: "Within the budget", "Production build", "Files loaded by path are built", "Over the budget". Also verify "Reply text stays out of the first load".
