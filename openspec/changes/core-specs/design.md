# Design: core-specs

## Context
`core-module` kept the specs here (its decision D6). That is now reversed.

## Design decisions

### D1. No core behaviour is specified here (Agreed)
`r in here <=> some code in this repository carries out all of r`
Each repository owns its features. What the assistant understands, decides, remembers or says is the core's. Capture, drawing, playback and the server are ours.

### D2. Move whole requirements word for word; split mixed ones (Agreed)
`all_in_core(r) -> core.spec[r] = r; mixed(r) -> core.spec[r_core] + here.spec[r_ours]`
Finished requirements become main specs in the core; unfinished ones stay open there in the change `carried-over`. A moved text may still say "the browser".

| Was one requirement | Stays here | Went to VoAI-core |
|---|---|---|
| Actions chosen by the model | Actions offered to the model | Actions chosen by the model |
| Conversation like a person | Small talk answered like a person | Conversation like a person |
| Rules when the model is unavailable | Conversation switch | Rules when the model is unavailable |
| What goes to Sarvam | What goes to Sarvam | What the agent is told |
| Missing key banner | Key banner on screen | Missing key banner |
| Language detection and switching | Spoken language identification | Language detection and switching |
| Retry screens within 3 attempts | Retry screens show the attempt | Retry screens within 3 attempts |
| Spoken templates and voice | Voice for replies | Replies from templates |
| Approximate count when a few pockets are unclear | same name | At least N tablets |
| The request names the problem | The reading names the problem | The request names the problem |
| Results per class | same name | Reading results logged |
| Label text reading, Swappable vision engines | same names | Chosen reader then device reader |
| Limited cloud use | Molmo points at the pills (its cloud-off case) | Limited cloud use |

### D3. Moved requirements are not recorded as removed (Agreed)
`no REMOVED delta; the product keeps every behaviour`
The record is the table in `openspec/traceability.md`. Designs written before the move are copied to `docs/history/` in the core. Changes whose requirements all moved are deleted here.

## High-level architecture flow
`docs/architecture/c4.md`.

## Low-level component design
None.

## Data contracts
`docs/api/core-contract.md`, `docs/where-to-work.md`, and `docs/host-ports.md` in the core.

## Tool schemas
None.

## Agent flow
None.

## Open decisions
None.

## Risks
A feature that touches both repositories now needs a change in each.
