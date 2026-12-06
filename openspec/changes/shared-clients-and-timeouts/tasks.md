# Tasks

One task per requirement. Spikes and review gates are in `design.md`, not here.

## 1. shared-clients-and-timeouts

- [x] 1.1 [Requirement: One client per service for the app's life] Add the singleton client classes and use them in agent, ocr, cloud, tts, speech and health, with tests. Verify: "Calls share one client", "Built on first use", "Closed at shutdown", "Replaced in a test", "Speech stream stays per session".
- [x] 1.2 [Requirement: Label read time limit] Give the label read its own limit and log its timeouts, with tests. Verify: "Label read has its own limit", "Timeout is recorded", "Browser waits as long as the server", "Fallback unchanged".
- [x] 1.3 [Requirement: Device reading stops early] Stop reading quarter turns once the missing fields are confirmed, and log turns and time, with tests on the fixtures. Verify: "Upright read is enough", "A turn confirms what is missing", "No turn confirms", "Cost recorded".
- [x] 1.4 [Requirement: Recheck of a service found down] Add the optional recheck round, with tests. Verify: "Off by default", "Recheck round", "Recovered service is used again", "Still down", "Stopped at shutdown".
