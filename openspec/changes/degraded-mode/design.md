# Design

## Context

Phase 1's last change. The engine already journals resolved facts (dice, content decisions, turn structure, state deltas) and re-materializes state by folding them. Degraded mode must follow the same pattern: the condition is a fact recorded in the journal, the status is queryable state, and replay reproduces it. The prime directive's degraded-mode clause names three causes — LLM down, broke, three strikes — and requires the player to *see* the state, which means it must survive replay and be composable into view-models.

## Goals / Non-Goals

- Goals: a tiny, total, deterministic tracker; degradation as journal facts; replay-safe status; canonical trigger vocabulary without locking games out of their own.
- Non-Goals: detection of any kind, budget accounting, fallback content, UI, auto-resume — all later layers (see proposal out-of-scope).

## Decisions

### D1. Reported, never detected

The tracker has no clock, no network, no heuristics. `report(trigger, detail?)` records what the caller asserts. This keeps Layer 0 fully offline-testable and keeps *judgment* (is the LLM actually down? is the budget spent?) in Layer 1 services where it belongs. The three canonical triggers are exported string constants — `LLM_DOWN = 'llm_down'`, `BUDGET_EXHAUSTED = 'budget_exhausted'`, `THREE_STRIKES = 'three_strikes'` — but the trigger parameter accepts any non-empty string, recorded verbatim. A strict union would force a schema migration for every game-specific trigger; verbatim strings keep the journal fact flexible while constants keep the vocabulary discoverable.

### D2. Every report is a fact; status shows the latest trigger

Reporting while already degraded journals another `degraded.entered`. Rationale: the journal records what happened, and "budget exhausted" after "llm down" is a real, auditable occurrence — suppressing it would hide information. The status is a fold of the events, so it naturally reflects the most recent trigger. This makes the status definition trivial: `degraded` iff entered-events outnumber exited-events in the fold, with trigger/detail from the latest entered.

### D3. Resume-while-normal is a no-op

`resume()` on a normal tracker journals nothing. Journaling a vacuous exit would pollute the fact stream and make the fold's invariant (entered > exited ⟺ degraded) harder to reason about. Idempotent-by-omission.

### D4. Status initializes from the journal

The tracker's constructor folds `journal.events` through the same fold it uses live, so a tracker created over a resumed session's journal starts in the correct state. This costs one O(n) pass at construction and removes a whole class of "tracker says normal but the journal says degraded" bugs. The fold function is the exported `applyDegradedEvent`, so construction-time initialization and game reducers cannot drift.

### D5. Tolerant reducer fold, mirroring `applyDeltaEvent`

`applyDegradedEvent(status, event)` returns the status unchanged for: events of other types, non-object payloads, malformed trigger/detail fields. Games' reducers must stay total over every registered event type; the turn-loop change established this pattern and its rationale.

### D6. Event payloads

- `degraded.entered`: `{ trigger: string (non-empty), detail?: string (non-empty) }` — `detail` is omitted from the payload when absent, so facts stay minimal.
- `degraded.exited`: the tracker journals `{}`. The validator requires a JSON object and — consistent with every other event validator, which check required fields and tolerate extras — does not reject additional fields, so a game that wants to record *why* it resumed can do so without a schema change; the fold exits on any object payload. No required data, because the fold only needs the transition.

Both are exported as `degradedEventDefinitions` for registry assembly. Registration is the game's responsibility; a forgotten registration fails at first append with the journal's `UNKNOWN_EVENT_TYPE` error (the journal does not expose its registry, so — as with turn events — there is no construction-time check; the failure mode is precise and immediate).

### D7. Error model

`DegradedError` with codes `INVALID_CONFIG` (construction: journal missing `append`/`events`) and `INVALID_TRIGGER` (empty or non-string trigger; empty or non-string detail). Validation happens before any append, so a rejected call journals nothing. Degradation *itself* never throws — reporting and resuming with valid shapes are always normal outcomes.

### D8. No turn-loop changes

The loop's `PhaseOutcome { status: 'skipped', attempts, reasons }` is already the three-strikes signal, and `ProposalSource` is already the seam for switching to fallback content. A tracker dependency inside the loop would couple two capabilities for no capability gain; the game wires `skipped → report('three_strikes')` and `status.degraded → fallback source` in a few lines.

## Risks / Trade-offs

- **Verbatim triggers can drift** (typos create near-duplicate triggers). Mitigation: canonical constants exported and used in tests/docs; games are one grep away from their own trigger strings. Accepted — flexibility beats a closed union at Layer 0.
- **Status is not part of game state**, so a game that forgets to fold degraded events loses the status on replay. Mitigation: `applyDegradedEvent` mirrors `applyDeltaEvent`'s composition pattern; the root-export test demonstrates a composed reducer folding both.

## Migration

None — purely additive. No existing module changes; the package root gains one more export block.

## Open Questions

- None.
