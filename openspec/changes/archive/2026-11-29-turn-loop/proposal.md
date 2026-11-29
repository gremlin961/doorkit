# Proposal

## Why

Layer 0's last structural piece: something must own the shape of a turn. The prime directive requires that code owns the structure — the LLM fills content within a turn, never adds, removes, or reorders its phases. Today the engine can validate and journal individual proposals, but nothing sequences them into turns, applies accepted effects to state, or records turn structure as facts. The turn loop is that owner: declared phases run in order, every proposal passes the gate, accepted effects become `state.delta` facts, and replay from the journal reproduces the turn exactly.

## What Changes

- Introduce the **turn loop**: `createTurnLoop({ journal, gate, maxAttempts? })` with `runTurn({ turn, phases, state, source })` executing one turn through its declared phases, in order.
- **Declared phases are facts**: the loop journals a `turn.started` event carrying the turn number and the declared phase list — the structure as recorded fact; the source supplies content per phase but cannot alter the structure.
- **One proposal pipeline per phase**: the loop asks the proposal source (a game-supplied function — Layer 0 tests use deterministic sources; Layer 1 will adapt LLM services) for a proposal, up to `maxAttempts` (default 3 — three strikes); every proposal goes through the gate; a rejected attempt retries; an accepted proposal's effects are applied in order and journaled as a `state.delta` event (turn, phase, changes); `turn.phase_completed` is journaled.
- **Exhausted attempts skip the phase**: after `maxAttempts` failed attempts (including source declines), the phase is skipped — journaled as `turn.phase_skipped` with the reasons — and the turn continues to the next phase. Skipping is a normal outcome, never an error; degraded-mode behavior builds on this in the next change.
- **Effect application semantics** (shared by live play and replay): `set` assigns, creating plain-object intermediates as needed; `add` adds to an existing finite number. The loop never mutates the caller's state; it threads a new state through the phases and returns the result.
- **Replay consistency by construction**: the loop applies state changes through the same exported `applyEffects` / `applyDeltaEvent` functions games use in their reducers, so folding the journal re-materializes exactly the state live play produced.
- **Gate extension — effect applicability is game legality** (delta on the `validation-gate` capability): the gate now also rejects proposals whose effects cannot apply to the current state (`add` to a missing or non-numeric path; `set` into a non-object intermediate), with reasons naming the effect. This keeps the gate the single checkpoint and prevents the loop from ever holding an accepted proposal it cannot apply — without it, the loop would have to journal contradictory accepted-then-rejected facts.
- Turn-loop event types (`turn.started`, `turn.phase_completed`, `turn.phase_skipped`) are exported as registry definitions that games register alongside the core event types when assembling their journal; a forgotten registration fails loudly with the journal's precise `UNKNOWN_EVENT_TYPE` error.

Sized for one session: the largest remaining Phase 1 change, but each piece is small — effect semantics, three event types, one driver — with no new dependencies and fully offline tests. Nothing is silently deferred; if implementation reveals more, I stop and surface it.

Out of scope (explicit):

- **Multi-turn sessions and turn scheduling** — the game drives when turns happen and owns turn/phase position in its state; the loop executes one declared turn. Daily-turn economy is Layer 3.
- **Mid-turn resume** — a resumed game declares the phases that remain; replay of completed turns works fully.
- **Fallback proposal hooks and seed-bank integration** — the source is the game's abstraction; seed banks and budget-governed degradation are Layer 1 / Phase 3.
- **LLM sources** — none; fully offline.
- **Branching or conditional phase structure** — a flat ordered phase list in v1.
- **Imposing position fields on game state** — the loop journals structure as facts; games fold them into whatever state shape they own.

## Capabilities

### New Capabilities

- `turn-loop`: The turn loop with declared phases — code owns the structure; phases run in declared order, every proposal passes the gate, accepted effects apply in order as journaled state deltas, exhausted phases skip with journaled reasons, and replay from the journal reproduces live play exactly.

### Modified Capabilities

- `validation-gate`: game legality now includes effect applicability — a proposal whose effects cannot apply to the current state is rejected with reasons naming the effect, keeping the gate the single checkpoint before adjudication.

## Impact

- **Code**: new `src/turn/` module (effect semantics, turn events, loop driver) exported from the package root; small extension to `src/gate/gate.ts` (applicability check); new vitest suites alongside.
- **API surface**: fifth public engine API; consumes the gate, the proposal schema, and the journal. Games assemble: journal (with turn event definitions registered) + gate + loop. Layer 1 services implement proposal sources.
- **Dependencies**: none new.
- **Downstream risk**: turn event payload shapes and effect semantics are journal facts — pinned by tests, additions backward-compatible. The gate's new applicability check only rejects proposals the loop could not apply, so no previously-accepted flow changes.
