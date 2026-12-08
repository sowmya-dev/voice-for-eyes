# Design: agent-context-and-caching

## Context
Issue #5, section 2. `decide_messages` and `word_messages` in `backend/app/agent.py` already put the system prompt first and the user's words last. `tool_schemas()` rebuilds the list on every decide call. The browser sends 12 turns to both calls (`DIALOG_SIZE`) and stores cloud history without a cap. See [`proposal.md`](proposal.md).

**Prompt caching, looked up 2026-12-06 (nothing verified live; no keys here):** a third-party page (LiteLLM) lists prompt caching for `sarvam-105b` and `sarvam-105b-conversations`; Sarvam's changelog adds an optional `x-session-affinity` header on `/v2/chat/completions` (not the `/v1` endpoint this app uses) so later turns can reuse cached context. OpenRouter documents automatic caching for most providers with sticky routing, and says nothing specific about `:free` models. A stable prefix is what any prefix cache needs, so decision 1 helps whichever applies. Moving to `/v2` and sending the header is a separate change.

## Design decisions
All Agreed (user, 2026-12-06: "implement every section").

### 1. Fixed parts first, locked by a test
- **Status:** Agreed
- **Plain English:** The order is already right; a test now fails if someone puts changing text before the fixed prompt or changes the tool list between calls.
- **Pseudo-technical:** `messages = [system(prompt by language), system(state), *history, user]; tools = tool_schemas() (same bytes)`

### 2. Wording needs fewer turns
- **Status:** Agreed
- **Plain English:** Wording a fixed draft needs the last few turns, not twelve; deciding still sees twelve.
- **Pseudo-technical:** `WORD_HISTORY = 4; words(): history: state.dialog.slice(-WORD_HISTORY); decide(): slice(-DIALOG_SIZE)`

### 3. Tool list built once
- **Status:** Agreed
- **Plain English:** It never changes while the app runs.
- **Pseudo-technical:** `@functools.cache def tool_schemas()`

### 4. Cloud history capped
- **Status:** Agreed
- **Plain English:** Only the last 4 pairs are ever sent, so only 4 are stored.
- **Pseudo-technical:** `cloudHistory[task].push(pair); if length > 4: shift()`

## High-level architecture flow
```text
request = [fixed: system prompt, tools] + [changing: state, history, user words or draft]
```

## Low-level component design
| Component | Responsibility | Interaction |
|---|---|---|
| `decide_messages`, `word_messages` | build the request, fixed parts first | `ask_sarvam` |
| `tool_schemas()` | the cached tool list | `decide` calls |
| `words()` in `assistant.js` | sends 4 turns | `ports.agent.word` |

## Data contracts
```text
AgentRequest.history: AgentTurn[0..12]   (word sends at most 4)
```

## Tool schemas
Unchanged; built once.

## Agent flow
Unchanged.

## Open decisions
- Moving to `/v2/chat/completions` with `x-session-affinity`, and reading `cached_tokens` from the reply, to confirm caching on live calls. Separate change.

## Risks
- With 4 turns, a reworded reply sees less of the conversation. Facts still come from the draft, so none can be lost.
