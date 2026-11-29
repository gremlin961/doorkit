# Proposal

## Why

The prime directive's engine side — "the engine validates and bounds" — needs its gatekeeper. The schema exists (content-proposal-schema) and the journal can record content decisions, but nothing yet decides whether a proposal is legal right now, bounds it against caps, or records that decision as a fact. The validation gate is that checkpoint: every proposal — LLM-emitted or seed-bank-frozen — passes through it before adjudication, and every decision (accepted or rejected, with complete reasons) is journaled. This is what makes "rejected LLM proposals are journaled too" automatic instead of caller discipline.

## What Changes

- Introduce the **Validation Gate**: `createValidationGate({ journal, caps? })` producing a gate whose `evaluate(proposal, state)` decides, records, and returns a decision.
- **Three checks in a fixed order**:
  1. **Schema** — the shared structural validator; a structurally invalid proposal is rejected with the schema's complete reasons (preconditions and caps cannot be evaluated on a malformed proposal).
  2. **Caps** — configured structural limits (narration length, tag / precondition / effect counts); unset caps constrain nothing.
  3. **Game legality** — every precondition must hold against the supplied game state, evaluated through a generic dot-path accessor; unevaluable conditions (missing path, non-numeric ordering comparison) fail the proposal with reasons identifying the precondition.
- **Every decision journaled**: accepted → `content.accepted` carrying the proposal; rejected → `content.rejected` carrying the proposal (or a JSON-safe `received` evidence wrapper for values that are not JSON objects) and the non-empty reasons. Rejection is a normal outcome, never an error.
- **The gate never mutates state**: evaluation reads state only; applying accepted effects is adjudication — the turn loop's job.
- **Deterministic decisions**: same proposal, state, and config produce the same decision and reasons.
- Typed error model (`GateError` with stable codes) for construction and state-shape errors; `evaluate` itself never throws on any proposal input.

Sized for one session: one self-contained module on top of the schema and journal, no new dependencies, fully offline tests.

Out of scope (explicit):

- **Adjudication** — applying accepted effects to state is the `turn-loop` change; the gate only decides and records.
- **Where proposals come from** — LLM services (Layer 1) call the gate; no LLM code here.
- **Per-path effect magnitude caps / balance clamping** — the rules module's concern (BarneySplat clamps `score_delta` in its own adjudication).
- **Seed-bank lookup and matching** — Phase 3; the gate validates whatever proposal it is handed.
- **Richer condition logic** — conjunctions/disjunctions beyond the schema's implicit AND; named game predicates.
- **Batch or async evaluation** — one proposal per call, synchronous.

## Capabilities

### New Capabilities

- `validation-gate`: The engine's checkpoint before adjudication — schema validation, configured caps, and game-legality preconditions evaluated against current state, with every accept/reject decision journaled as a fact with complete reasons.

### Modified Capabilities

- (none — the gate appends events under the existing journal contract)

## Impact

- **Code**: new `src/gate/` module (path resolution, caps, gate) exported from the package root; new vitest suites alongside. No existing code is modified.
- **API surface**: fourth public engine API; consumes the proposal validator and the journal's `content.accepted` / `content.rejected` events. The turn loop (next change) consumes gate decisions and applies accepted effects.
- **Dependencies**: none new.
- **Downstream risk**: decision and reason formats are journal facts — they are pinned by tests and must stay stable; additions (new caps, new ops) are backward-compatible.
