# Proposal: safety-rules

## Why
A wrong expiry or dosage answer can harm a user who cannot check the label.

## What Changes
- Dates are paired with their labels however they are printed; two unlabelled dates give the later as the expiry; contradicting dates are not used (D20).
- Every labelled date is read with its label; the expiry comes only from an EXP word beside its date, in any layout.
- Words of understanding ("understood", "artham ayyindi", "samajh gaya") confirm the risk question.
- Deterministic rule engine for label-only expiry and dosage answers.
- Expired warning, no dosage for expired medicine and risk confirmation.

## Capabilities

### New Capabilities
- `safety-rules`: see [`specs/safety-rules/spec.md`](specs/safety-rules/spec.md).

### Modified Capabilities
None.

## Impact
New behaviour; no archived specs are affected. Source mapping: [`openspec/traceability.md`](../../traceability.md).
