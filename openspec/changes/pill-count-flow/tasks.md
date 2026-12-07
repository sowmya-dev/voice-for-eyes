# Tasks

One task per requirement. Spikes and review gates are in `design.md` (decision 1), not here.

## 1. pill-count-flow

- [x] 1.1 [Requirement: Pocket confidence bar] Add `POCKET_CONFIDENCE` (default 0.7, document it in `.env.example`), apply it to `pill_present` and `no` in `to_strip_result`, ask Roboflow from a floor of 0.2, and carry each accepted pocket's confidence, with tests. Verify: "Pill above the bar is counted", "Pill below the bar is dropped", "Bar set in settings", "Setting not a number", "Roboflow asked from a low floor", "Other classes keep their bar".
- [x] 1.2 [Requirement: Count by vote across frames] Replace the two-frame equality in `countFrames` with the vote (two frames first, up to two more when they differ), with tests. Verify: "First two frames agree", "More frames settle a disagreement", "No clear winner", "Frame with no pockets does not vote", "Too few usable frames", "Empty pockets decided the same way".
- [x] 1.3 [Requirement: Reason for no count] Return `why` from `countFrames`, choose the request or the final answer from it in `assistant.count()`, and add the four sentences in four languages, with tests. Verify: "Counting service not working", "Nothing found asks for the clear side", "Frames disagree asks to hold still", "Too few frames asks for steadiness and light", "Still no count after the one request", "Reason in another language".
- [x] 1.4 [Requirement: Count log] Write the one `flow=strip` line with kept and dropped confidences, the bar and the reason, with tests. Verify: "Accepted pockets logged", "Dropped pockets logged", "Service error logged", "Nothing in the log but numbers".
