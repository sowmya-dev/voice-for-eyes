# Spec Delta

## Purpose
Shows the assistant's state on screen, following the VoAI design export, while voice stays the main way to use the app.

## ADDED Requirements

### Requirement: Design tokens and type
Screens SHALL use the colours, radii and font stacks in `docs/design/voai/tokens.css`, Atkinson Hyperlegible for English and the matching Noto Sans font for each Indian script, and SHALL keep every text and background pair at a contrast of at least 4.5:1.

#### Scenario: Token colours
- **WHEN** a screen is rendered
- **THEN** its colours come from the design tokens

#### Scenario: Script font
- **WHEN** the session language is Hindi, Marathi, Telugu, Kannada, Bengali, Gujarati, Malayalam, Odia, Punjabi or Tamil
- **THEN** text uses that script's Noto Sans font

### Requirement: Screen set
The client SHALL provide these screens: 1 Ready, listening; 1b Redirected to start; 2 Noisy speech check; 3 Medicine identified; 4 Expired warning; 5 Can't read label; 5d Come back later; and 6 Settings, with the content listed for each in the design spec.

#### Scenario: Expired screen
- **WHEN** the `View` names screen 4
- **THEN** screen 4 is shown, with the warning text, a warning icon and a warning border

#### Scenario: Identified screen
- **WHEN** the `View` names screen 3
- **THEN** screen 3 shows the spoken answer and the risk question the `View` holds

### Requirement: Retry screens show the attempt
Screens 5b Flip or rotate and 5c Taking a photo SHALL show which attempt of 3 it is, as three dots and "Attempt N of 3", taken from the `View`.

#### Scenario: Second attempt
- **WHEN** the `View` asks for screen 5b on the second attempt
- **THEN** it says "Attempt 2 of 3" and shows two of three dots filled

### Requirement: Phone layout
On widths below about 972 px, answer screens SHALL show the answer first and the camera on a second view, switched by "show camera" and "back to answer". Wider screens SHALL show both panes.

#### Scenario: Phone answer first
- **WHEN** screen 3 is shown 390 px wide
- **THEN** the answer is shown first and the camera is one command away

#### Scenario: No overflow
- **WHEN** any screen is loaded at 320, 390, 768, 1024 or 1280 px wide
- **THEN** nothing extends past the viewport

### Requirement: Accessible screens
Screens SHALL use real links and buttons, label icon-only controls, mark decorative images hidden, announce status and answers through live regions, show a 4 px focus ring, declare the page language, and never show a state by colour alone.

#### Scenario: Answer announced
- **WHEN** a new answer appears
- **THEN** it is in a live region that a screen reader announces

#### Scenario: Keyboard focus
- **WHEN** a control receives keyboard focus
- **THEN** a 4 px focus ring is visible

### Requirement: Settings screen
Screen 6 SHALL offer speaking speed with a sample, cloud help (off by default), always listening (on by default) and torch on at start (off by default), and SHALL have no language setting.

#### Scenario: Defaults
- **WHEN** settings are opened for the first time
- **THEN** cloud help is off, always listening is on and torch on at start is off

#### Scenario: Hear a sample
- **WHEN** the user changes the speaking speed and asks for a sample
- **THEN** a sample is spoken at the new speed
