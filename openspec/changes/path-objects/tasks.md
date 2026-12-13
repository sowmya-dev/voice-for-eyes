# Tasks

Agreed on 13 December 2026; tag `pre-obstacle-alerts-2026-12-13` is on main. Built and tested in `backend/tests/test_path.py` with Cloud Vision mocked; a real photo is checked after deployment. The existing backend tests must pass unchanged, with no edits to them, after each task. This change is merged before the apps use the route (the contract only grows).

## 1. Build
- [x] 1.1 [Requirement: Objects in a photo of the path] Add `backend/app/path.py` with the route and `objects_from`, register it, and add it to `docs/api/contract.md`. Verify: "Chairs found", "Nothing found", "Low scores dropped", "In the contract".
- [x] 1.2 [Requirement: Path check failures] Add the key, switch, health, timeout and size checks, with tests on a mocked Cloud Vision. Verify: "No key", "Switched off", "Service down", "Slow or failing", "Photo too large".
- [x] 1.3 [Requirement: Path check spending limits] Add the per-minute and per-day counters and `PATH_CALLS_PER_DAY` to `.env.example`. Verify: "Per minute", "Per day", "Other routes unaffected".
- [x] 1.4 [Requirement: Path check log] Add the meter, the rate in `rates.json` and the `flow` line, and a test that searches every log line for the photo's content. Verify: "Logged", "Photo kept out".
- [x] 1.5 [Requirement: Existing routes unchanged] Run the existing backend tests unchanged, and a label read after path checks against a mocked Cloud Vision. Verify: "Existing tests", "Label reading".
