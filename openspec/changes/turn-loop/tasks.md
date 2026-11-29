# Tasks

## 1. Effect semantics (shared by gate and loop)

- [x] 1.1 Create `src/turn/` with `types.ts` (loop config, turn requests, phase outcomes, turn results, proposal source), `errors.ts` (single `TurnLoopError` with stable codes `INVALID_CONFIG`, `INVALID_TURN`, `INVALID_PHASES`, `INVALID_STATE`), and `effects.ts`: `effectIssue(effect, state)` returning an applicability problem or null (`set`: intermediates absent-or-plain-object, leaf unconstrained; `add`: additionally an existing finite number at the path) and `applyEffects(state, effects)` (pure: clone, apply in order, `set` creates plain-object intermediates, `add` adds to the existing number); verify `npm run typecheck` passes and unit tests cover both functions against a shared case table so the gate's verdict and the applier's outcome agree on every case.

## 2. Turn events and the gate delta

- [x] 2.1 Implement `events.ts`: `TURN_STARTED` / `TURN_PHASE_COMPLETED` / `TURN_PHASE_SKIPPED` type constants with registry validators (turn: integer ≥ 1; phases: non-empty array of non-empty strings; phase: non-empty string; attempts: integer ≥ 1; skipped reasons: non-empty array of non-empty strings) and `applyDeltaEvent(state, event)` folding `state.delta { turn, phase, changes }` tolerantly (foreign payloads are a no-op); verify unit tests cover each validator's accept/reject cases and delta folding including foreign events.
- [x] 2.2 Extend the gate (delta on the `validation-gate` capability): after preconditions, check every effect with `effectIssue` and reject with `effects[i] cannot apply: <problem>` reasons, accumulating with caps and precondition failures; verify tests: add-to-missing-path, add-to-non-number, set-into-absent-intermediates, set-into-non-object, and accumulation with unmet preconditions.

## 3. The loop driver

- [x] 3.1 Implement `loop.ts`: `createTurnLoop({ journal, gate, maxAttempts? })` validating config at construction (`INVALID_CONFIG`) and `runTurn({ turn, phases, state, source })` validating the request before journaling anything (`INVALID_TURN`, `INVALID_PHASES`, `INVALID_STATE`), then journaling `turn.started`, running each declared phase in order — ask the source (up to `maxAttempts`, default 3), gate.evaluate, on acceptance apply effects via `applyEffects`, journal `state.delta` then `turn.phase_completed`, on exhaustion journal `turn.phase_skipped` with the last reasons and continue — and returning the resulting state plus per-phase outcomes (status, attempts, accepted proposal, skip reasons); verify tests: declared order, structure journaled, retries and declines consume attempts, acceptance on a later attempt, skip after exhaustion with the turn continuing, phases seeing prior phases' effects, and the input state never mutated.
- [x] 3.2 Verify replay consistency in tests: build a journal by running a multi-phase turn with mixed set/add effects, then fold its state-delta events from the initial state via `applyDeltaEvent` and assert the result deeply equals the loop's returned state; verify the same through the journal's `reMaterialize` with a composed game reducer.

## 4. Package exports and full verification

- [x] 4.1 Re-export the turn API from `src/index.ts` with module JSDoc stating the ownership contract (code owns the turn structure, never the LLM; the gate is the single checkpoint; the loop decides nothing and journals facts); verify a test imports the loop from the package root and `npm run typecheck`, `npm test`, and `npm run lint` all pass.
- [x] 4.2 Run `npm test` and review the suite against every scenario in `specs/turn-loop/spec.md` and the added `validation-gate` scenarios; verify each scenario maps to at least one named passing test.

## Workflow follow-up

- Validate the change with `openspec validate turn-loop` before requesting review.
- Archive the change once approved (`openspec archive turn-loop --yes`), then run `openspec validate --specs --strict`.
- Tick the `turn-loop` line in `ROADMAP.md` after archive.
