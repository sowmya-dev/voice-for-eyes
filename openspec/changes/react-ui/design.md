# Design: react-ui

## Context
The user requires the web UI in React (issue #42). Today `web/js/app.js` keeps a `view` and a `ui` object, mutates them, and calls `renderer.draw(view, ui, strings)`; `web/js/ui/render.js` rebuilds the DOM by hand. The design export's React mapping is in [`docs/design/voai/voai-spec.md`](../../../docs/design/voai/voai-spec.md) section 12. The app must stay light on low-bandwidth networks: the app's JavaScript is about 150 KB gzipped today (at nginx's compression level), unminified and loaded as 45 separate files, including 130 KB raw of reply text for the seven later languages, which every user loads even if they never use them. React and react-dom add about 55-60 KB gzipped and Redux Toolkit with react-redux about 15-17 KB. Serving changes (cache-first service worker, cache headers) are issue #43. See [`proposal.md`](proposal.md).

## Design decisions
All decisions below were settled with the user on 2026-12-08 and are **Agreed**.

### 1. Real React, plain JS/JSX
- **Status:** Agreed
- **Plain English:** Components are React function components with hooks, written in JavaScript with JSX. No TypeScript, no Preact.
- **Pseudo-technical:** `react@19, react-dom@19, esbuild jsx:'automatic'; types by JSDoc where useful (View typedef already exists)`

### 2. esbuild stays the build tool
- **Status:** Agreed
- **Plain English:** The existing build compiles the JSX and produces one minified bundle. No Vite.
- **Pseudo-technical:** `build({entryPoints:['js/app.js'], bundle, minify, splitting, format:'esm', define:{'process.env.NODE_ENV':'"production"'}, external:['/vendor/*']})`

### 3. Redux Toolkit holds screen state
- **Status:** Agreed (the user chose it over a 1 KB library, accepting about 15 KB more on the first load)
- **Plain English:** One store holds what the screens draw. The app copies its `View` and device state into it each time it redraws, so the screens always show a snapshot the app cannot change behind their back.
- **Pseudo-technical:** `slice 'screen' { view, ui }; action publish({view, ui}) with structuredClone; selectors per component; serializable and immutable dev checks off (state is a plain copy); strings are not in the store`

### 4. The assistant and device code know nothing about React
- **Status:** Agreed
- **Plain English:** `core/` and `io/` stay as they are. Only `app.js` talks to the screens, through `publish` and an action callback.
- **Pseudo-technical:** `app.js: redraw() -> publish(view, ui); mountUi({ onAction, strings }); no import of react or redux under core/ or io/ (tested)`

### 5. Camera, live regions and overlay stay imperative
- **Status:** Agreed
- **Plain English:** A remount would drop the camera stream, and screen readers need steady live regions. So a small plain-JS "shell" updates the preview pane, the announcements, the banner and the overlay when the store changes. React draws everything else.
- **Pseudo-technical:** `ui/shell.js: store.subscribe -> set html lang, body data-screen/panel, #main class, #camera label and warn class, #chip text, #overlay children, #announce text and aria-live, #keyBanner and #keyStatus; <video> never touched`

### 6. React best practices
- **Status:** Agreed (user, 2026-12-08)
- **Plain English:** Small function components, hooks only, narrow selectors, stable keys, semantic elements, accessibility linting, no raw HTML insertion (icons are JSX), an error boundary at the root, and one place (a context) for the app's action callback and strings.
- **Pseudo-technical:** `eslint 9 + react, react-hooks, jsx-a11y recommended; no dangerouslySetInnerHTML; keys from ids, never array index for changing lists; useSelector with primitive or stable selectors; React.memo only where a profile shows a need; <StrictMode> in tests; class ErrorBoundary at the root`

### 7. Screen by screen, one pull request
- **Status:** Agreed
- **Plain English:** Screens are ported in order (home, answer and warning, retry and photo, reading, noisy-speech, settings) and each is checked against the old output before the old renderer is deleted. The pull request holds the finished port.
- **Pseudo-technical:** `golden check per screen: render old and new from the same View, compare text, data-key list, roles`

### 8. Component tests with Testing Library and happy-dom
- **Status:** Agreed
- **Plain English:** Components are tested in a fake browser inside `node --test`. The pure helpers move to a plain `.js` file so older tests keep importing them.
- **Pseudo-technical:** `@testing-library/react + @happy-dom/global-registrator (dev only); test/jsx-hooks.mjs loads .jsx through esbuild; ui/helpers.js: fill, countRequestTitle, serviceRows`

### 9. First-load budget is today's size
- **Status:** Agreed
- **Plain English:** The first-load JavaScript, compressed, may not be larger than it is today. The build fails if it is. Minifying and bundling the app code is not enough to pay for React and Redux, so the reply text of every language except English is loaded the first time that language is used (agreed with the user, 2026-12-08, after a first build came out 24% over).
- **Pseudo-technical:** `web/size-budget.json { firstLoadGzipBytes: 149949 }, measured at gzip level 1 (nginx's default) on main's js/ files; app-build.js gzips the entry plus statically imported chunks; test/budget.test.js. templates.js: TEMPLATES = { en }; loadReplyText(lang) dynamic-imports reply-text/<lang>.js; assistant follow() awaits it before replying; render() falls back to English when a table is missing`

## High-level architecture flow
```mermaid
flowchart LR
    A["app.js<br/>wiring"] -->|"publish(view, ui)"| S[("Redux store<br/>view, ui snapshot")]
    S --> R["React components<br/>header, screens, nav, buttons"]
    S --> SH["shell.js<br/>preview pane, live regions,<br/>banner, overlay"]
    R -->|"onAction(key)"| A
    A --> AS["core/assistant.js<br/>io/ports.js<br/>unchanged"]
    AS -->|"setView, redraw"| A
```

## Low-level component design
- `ui/helpers.js`: `fill`, `countRequestTitle`, `serviceRows` (pure, moved from `render.js`).
- `ui/icons.js`: the icon drawing data, used by the React `Icon` and by the plain-DOM overlay.
- `core/templates.js`: `loadReplyText(lang)`; `core/reply-text/{hi,te,kn,...}.js` hold each language's text.
- `app-build.js`: the production bundle and the first-load measurement; `size-budget.json`: the budget.
- `ui/store.js`: slice, `publish`, `store`.
- `ui/context.js`: `UiContext` with `{ onAction, strings }`; hooks `useAction()` and `useT()` (strings for the current language).
- `ui/parts.jsx`: `Icon`, `Button`, `Card`, `Tiles`, `RiskCard`, `MicBlock`, `Toggle`, `Dots`.
- `ui/screens.jsx`: one component per screen and the `Assistant` that picks one by `view.screen`.
- `ui/chrome.jsx`: `Header`, `Nav`, `Controls`, `Notices`.
- `ui/App.jsx`: provider, error boundary, focus restore, `mountUi()` into `#header`, `#assistant`, `#nav`, `#controls`.
- `ui/shell.js`: the imperative part (decision 5).
- `index.html` keeps the static skeleton (`#camera`, `<video>`, `#chip`, `#overlay`, live regions).

## Data contracts
- Store state: `{ view: View, ui: { settings, panel, muted, torchOn, partial, keyNotSet, notices: string[], cameraState, banner, health } }`. `View` is the typedef in `core/contract.js`.
- `publish({ view, ui })` replaces the state with a `structuredClone` of its payload.
- `onAction(key: string)`: the same keys as today (`mic`, `mute`, `torch`, `back`, `continue`, ...).
- `strings`: the existing `strings.json`, keyed by language.

## Tool schemas
None. No agent tool changes.

## Agent flow
None. The assistant is not changed.

## Open decisions
- Whether the service worker keeps working unchanged with the single bundle until issue #43 lands. Checked by the existing `sw.test.js` and by loading the page offline.

## Risks
- **First-load size.** React and Redux add about 75 KB gzipped. Measured result: 144,044 bytes against a budget of 149,949 (5.9 KB, about 4%, smaller than today), after minifying and loading the reply text of other languages on demand. Mitigation: the budget check fails the build.
- **A language's text is not loaded** when the user is offline and has never used it. The reply is then in English. Mitigation: caching it ahead of time belongs to issue #43 (service worker).
- **A reply could be made before its text is loaded.** Mitigation: `follow()` awaits `loadReplyText` before the reply is built; tests load the tables they read.
- **Camera stream drops** if the preview is remounted. Mitigation: decision 5, and the "Preview survives screen changes" test.
- **Screen-reader announcements change** if live regions are redrawn. Mitigation: they stay imperative.
- **Immer freezes** whatever is stored. Mitigation: the store only receives deep copies.
- **Dev dependencies grow** (test and lint tools). They are not shipped.
