# Spec Delta

## Purpose
Draws the app's screens with React while keeping the voice, camera and screen-reader behaviour, and the first load, as they are today.

## ADDED Requirements

### Requirement: Screens are React components
The system SHALL draw the header, every screen, the notices, the navigation line and the camera buttons as React function components that read only the `View` (see `core/contract.js`) and the device state. Each button SHALL keep its `data-key`, accessible name and action. Text from the camera, the user or the cloud SHALL be rendered as text, never as markup.

#### Scenario: Same screens as before
- **WHEN** the assistant publishes a `View` for each screen
- **THEN** the page shows that screen's text, tiles, buttons and status exactly as the hand-built screens did

#### Scenario: Buttons send their action
- **WHEN** the user presses the mic, mute, settings, back, start over or a settings switch
- **THEN** the app receives that button's `data-key` as the action

#### Scenario: Text is never markup
- **WHEN** a spoken answer or a medicine name contains angle brackets or tags
- **THEN** the page shows them as text and creates no element from them

#### Scenario: A component fails
- **WHEN** a component throws while drawing
- **THEN** an error boundary shows a short plain message, the camera preview keeps running and the app keeps listening

#### Scenario: Lint rules
- **WHEN** the lint check runs on the components
- **THEN** it reports no hook-rule or accessibility errors

### Requirement: Screen state in a store
The system SHALL hold what the screens draw (the `View` and the app's device state) in one Redux Toolkit store, replaced as a whole each time the app publishes, and the components SHALL read it with selectors. The assistant, the rules and the device code (`core/` and `io/`) SHALL NOT import React or Redux. When a redraw replaces the screen under a focused button, focus SHALL return to the button with the same `data-key`.

#### Scenario: A published View is drawn
- **WHEN** the app publishes a new `View`
- **THEN** the components show it, and the store holds a copy that later changes to the app's own objects cannot alter

#### Scenario: Core and device code stay free of React
- **WHEN** the imports of the shared core (`voai-core`) and `web/js/io/` are scanned
- **THEN** none of them imports React, react-dom, Redux or the store

#### Scenario: Focus is kept
- **WHEN** a button has focus and the screen is redrawn with a button of the same `data-key`
- **THEN** that button has focus afterwards

### Requirement: Camera and announcements stay outside React
The system SHALL NOT draw the camera `<video>`, the live regions (`#announce`, `#keyStatus`), the key banner or the camera overlay from React. The preview element SHALL be the same element on every screen. The announcement region SHALL say each new answer once, assertively for a warning or an emergency and politely otherwise. The key banner and its status line SHALL behave as in `missing-key-banner`.

#### Scenario: Preview survives screen changes
- **WHEN** the screen changes several times
- **THEN** the camera `<video>` is the same element with the same stream

#### Scenario: Answer announced once
- **WHEN** an answer is published twice with the same text
- **THEN** the live region is changed once; and for a warning or emergency it is set to assertive

#### Scenario: Overlay follows the View
- **WHEN** the `View` asks to move the camera left, to turn the strip over, or to hold still with a countdown
- **THEN** the overlay shows that arrow, pair of arrows, or frame and count

### Requirement: First-load budget
The system SHALL build the app's own JavaScript as minified bundles for production, without development-only code, and the first-load bundle (the entry and the files it imports at start-up, gzipped the way nginx does) SHALL NOT be larger than the budget, which is the gzipped size of the app's JavaScript before this change. A build that exceeds the budget SHALL fail and say by how much.

#### Scenario: Within the budget
- **WHEN** the app is built
- **THEN** the gzipped first-load JavaScript is no larger than the budget recorded in `web/size-budget.json`

#### Scenario: Production build
- **WHEN** the bundle is inspected
- **THEN** it contains no development builds of React or Redux

#### Scenario: Files loaded by path are built
- **WHEN** the app is built
- **THEN** the files the page loads by a fixed path, such as the microphone's audio worklet, are in the output at that path

#### Scenario: Over the budget
- **WHEN** the first-load bundle is larger than the budget
- **THEN** the build fails and names the size and the budget

### Requirement: Reply text loads on demand
The system SHALL load the reply text of every language except English when that language is first used, and SHALL NOT make a reply in a language before its text is loaded. When the text cannot be loaded, the reply SHALL be made in English and the next request SHALL try again.

#### Scenario: Reply text loads when a language is first used
- **WHEN** the user speaks Tamil for the first time
- **THEN** the Tamil reply text is fetched before the reply is made, the first-load bundle does not contain it, and asking for it again fetches nothing

#### Scenario: Reply text cannot be loaded
- **WHEN** a language's reply text cannot be fetched, for example offline before the language was ever used
- **THEN** the reply is made in English, the failure is logged to the console, and the next request tries again
