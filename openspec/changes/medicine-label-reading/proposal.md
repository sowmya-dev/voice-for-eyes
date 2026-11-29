# Proposal: medicine-label-reading

## Why
The user needs short spoken answers about medicines and food from what is printed.

## What Changes
- The brand name is preferred to the generic line, the per-strip count is read from three-part pack sizes, and machine-printed entries without colons are kept.
- Every labelled entry printed on the strip is gathered and kept with it, and any printed detail can be asked about.
- A missing expiry date is said as not found (failure-recovery decision 10).
- Danger-first identification with purpose from a bundled table.
- Printed-only counts, food labels, follow-ups and spoken templates.
- Replies that sound like a person: full sentences, a note that reading continues, and one offer of something not yet told.
- A count worked out from the printed pack size and the used pockets.
- Everything printed is kept by letter size and read back on request; the composition, generic name, maker and a plain description are answered from memory.
- The count is offered only when it is already known.

## Capabilities

### New Capabilities
- `medicine-label-reading`: see [`specs/medicine-label-reading/spec.md`](specs/medicine-label-reading/spec.md).

### Modified Capabilities
None.

## Impact
New behaviour; no archived specs are affected. Source mapping: [`openspec/traceability.md`](../../traceability.md).
