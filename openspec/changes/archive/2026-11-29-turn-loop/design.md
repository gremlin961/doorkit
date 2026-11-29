# Design

## Context

The gate (merged) decides and journals per-proposal decisions; the journal (merged) records facts and folds them through consumer reducers — its design explicitly reserved the `state.delta` payload shape for this change. What's missing is the owner of turn structure: phases in order, effects applied, replay consistent. BarneySplat v1's server drives its day/turn structure in code (`game.ts` advances day/turn, applies outcomes through `applyOutcome`) — the LLM never touches that machinery. This change generalizes it. See proposal.md — Why.

## Goals / Non-Goals

**Goals:**

- Structure as code and as fact: the declared phase list runs in order and is journaled at turn start.
- One proposal pipeline: source → gate → apply, with retries bounded by three-strikes defaults.
- Live play and replay share one effect-application code path, so re-materialization equals live results by construction.
- Rejection and skipping as normal outcomes — the degraded-mode change builds directly on the skip mechanism.

**Non-Goals:**

- Multi-turn scheduling, mid-turn resume, fallback hooks, LLM sources, branching phases.
- Imposing turn/phase position fields on game state — games fold turn events into their own shapes.

## Decisions

1. **The loop executes one declared turn; games drive turn progression.** `runTurn({ turn, phases, state, source })` runs the phase list once and returns the resulting state plus per-phase outcomes. *Alternative:* a session object iterating turns — rejected: turn scheduling (daily economy, session lifecycle) is Layer 3; a pure per-turn function composes everywhere.

2. **Turn structure is journaled as facts with dedicated event types.** `turn.started { turn, phases }`, `turn.phase_completed { turn, phase, attempts }`, `turn.phase_skipped { turn, phase, attempts, reasons }` — exported as registry definitions games register alongside the core four when assembling their journal. *Alternatives:* overloading `state.delta` with structure semantics — rejected: muddles "engine-adjudicated state change" with orchestration facts; the loop silently registering types on the game's registry — rejected: hidden mutation of game-assembled config. A forgotten registration fails at first append with the journal's precise `UNKNOWN_EVENT_TYPE` error, and the loop's tests demonstrate the assembly.

3. **Effect applicability is gate legality (delta on `validation-gate`).** The gate rejects proposals whose effects cannot apply: `add` requires an existing finite number at the path; `set` requires intermediates to be absent-or-plain-object (it creates absent ones). Without this, the loop would hold accepted proposals it cannot apply — forcing either contradictory accepted-then-rejected journal facts or a duplicate checkpoint in the loop. With it, the gate remains the single validator-and-bounder and the loop stays a pure orchestrator. Existing gate behavior is unchanged — the check only rejects proposals the loop could never have applied.

4. **Effect semantics: `set` creates plain-object intermediates; `add` is strict at the leaf.** `set { path: 'quest.stage' }` on `{}` yields `{ quest: { stage: … } }` — content may fill in the state shape it was authored against. `add` requires an existing finite number (no implicit zero-defaulting: explicitness beats convenience for journaled facts). Application is pure: clone, apply in order, return — the caller's state is never mutated. The tolerant fallback in the shared applier (`add` onto a non-number in a hand-edited journal applies as `0 + value`) exists only for replay robustness over foreign deltas; live proposals are pre-flighted by the gate so the fallback never fires in play.

5. **One decision event per proposal.** The pipeline is source → gate → apply; the gate journals the single `content.accepted`/`content.rejected` fact. The loop journals no content decisions of its own — applicability lives in the gate (Decision 3), so the loop never rejects.

6. **Retries and skips.** Each phase gets up to `maxAttempts` (default 3 — the three-strikes convention degraded mode builds on) of: ask source (a game-supplied function receiving phase, turn, state, attempt number, and the previous attempt's rejection reasons) → gate.evaluate. Rejections and source declines both consume an attempt; exhaustion skips the phase with a journaled `turn.phase_skipped` carrying the last reasons, and the turn continues. The source is the fallback point: seed banks and budget-governed degradation (Layer 1) implement it.

7. **Replay consistency by construction.** The loop applies accepted effects through exported `applyEffects(state, effects)` and journals `state.delta { turn, phase, changes }` where `changes` mirrors the applied effects. The exported `applyDeltaEvent(state, event)` folds such events (tolerant of foreign payloads — no `changes`, no-op). Games compose it into their reducers; folding the journal from the turn's initial state reproduces the loop's returned state exactly. The loop itself never folds — it threads state live and journals facts.

8. **Error model: one typed `TurnLoopError` with stable codes.** `INVALID_CONFIG` (bad journal, bad gate, non-positive `maxAttempts`) at construction; `INVALID_TURN`, `INVALID_PHASES`, `INVALID_STATE` for bad turn requests — validated before anything is journaled, so a failed call leaves the journal untouched. Mirrors the journal/gate/randomness error patterns.

9. **Module layout and exports.** `src/turn/`: `types.ts` (config, requests, results, source), `errors.ts`, `effects.ts` (applicability check + application — imported by the gate for its legality check; no import cycle: the loop uses the gate only as a type), `events.ts` (event constants, registry definitions, `applyDeltaEvent`), `loop.ts` (the driver), barrel `index.ts` re-exported from `src/index.ts`. Tests colocated, including the replay-equals-live test and a gate/apply agreement table.

## Risks / Trade-offs

- [Games must remember to register turn event definitions] → Explicit assembly with loud failure (`UNKNOWN_EVENT_TYPE` names the type); the loop's tests and JSDoc show the one-line assembly.
- [`set` creating paths lets content invent state shape] → Accepted for v1: sources are game-supplied (trusted content or engine-mediated LLM behind the gate); the gate's caps and preconditions bound them, and rules modules (Phase 3) tighten further.
- [Flat phase lists cannot express branching turns] → Deliberate v1 scope; BarneySplat-style fixed structures fit, and conditional structure can layer on top later without breaking the journal format.
- [Skip-on-exhaustion could silently drop a phase] → The skip is a journaled fact with reasons, visible in replay and to the degraded-mode change, which will make it player-visible.
- [Gate/apply semantic drift] → Both live in one module (`src/turn/effects.ts`); a shared case table tests that the gate's applicability verdict and the applier's outcome agree on every case.

## Migration Plan

Greenfield module plus one additive gate check — no migration. Land in one session: effects → events → gate delta → loop → tests → exports. Rollback is reverting the change; nothing else depends on it yet.
