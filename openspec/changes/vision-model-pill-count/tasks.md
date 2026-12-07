# Tasks

One task per requirement. The accuracy gate and the model choice are in `design.md` (decisions 2 and 5), not here. No task starts while a decision it depends on is Proposed.

## 1. vision-model-pill-count

- [ ] 1.1 [Requirement: Vision model pocket detector] Add the `vlm` engine to `POCKET_DETECTORS` in `backend/app/strips.py` (problem: `key_not_set` / `down`; run: `pocket_reader.read_pockets`), the `anthropic-vision` meter and its rate in `rates.json`, and `POCKET_VLM_MODEL` and the `vlm` choice in `.env.example`, with tests on a mocked client. Verify: "Chosen in settings", "Key not set", "Model setting", "Not the default", "Service error".
- [ ] 1.2 [Requirement: Pocket by pocket reading] Add `backend/app/pocket_reader.py`: the fixed prompt, the `report_pockets` tool, one forced tool call at temperature 0, and `to_result()` mapping a valid answer to the common detector result, with tests on recorded answers. Verify: "Clear strip counted", "Full strip", "Last tablet taken", "Browser vote unchanged".
- [ ] 1.3 [Requirement: No guessed count] Add `check_answer()` in `pocket_reader.py` returning a reason or none, and make `to_result()` return no count and no pockets for every reason, with tests. Verify: "One unclear pocket", "Foil side", "Two strips", "Grid does not add up", "No valid answer".
- [ ] 1.4 [Requirement: Vision model reading logged] Carry the reading's numbers and reason out of the adapter (taken out of the reply, as `kept` and `dropped` are) and add them to the `flow=strip` line in `vision_fallback`, with tests. Verify: "Counted reading logged", "Refused reading logged", "Nothing but numbers and names".
