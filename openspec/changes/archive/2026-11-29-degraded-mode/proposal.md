# Proposal

## Why

Layer 0's final piece. The engine's contract says degraded mode — LLM down, budget exhausted ("broke"), three strikes — is a **first-class game state the player sees, not an error path**. Today nothing owns that state: there is no way to record that content generation degraded, no way for a player-visible status to survive replay, and no canonical vocabulary for why. Without it, every Layer 1 service and game would invent its own ad-hoc degraded flag, and sessions would replay with degradation silently erased. Degraded mode must be journaled facts and queryable state, exactly like dice and deltas.

## What Changes

- Introduce the **degradation tracker**: `createDegradationTracker({ journal })` with `report(trigger, detail?)`, `resume()`, and a `status` getter returning `{ degraded, trigger?, detail? }`.
- **Degradation is reported, never detected**: the tracker performs no I/O, no health checks, no network probing — Layer 0 stays deterministic and offline. Callers (Layer 1 services, games) report triggers. Three canonical triggers are exported constants — `llm_down`, `budget_exhausted`, `three_strikes` — and any other non-empty string is recorded verbatim, so games can add their own without schema changes.
- **Transitions are journal facts**: entering journals `degraded.entered { trigger, detail? }`; resuming journals `degraded.exited`. Resuming while not degraded is a no-op that journals nothing. Reporting while already degraded journals another `degraded.entered` (each report is a fact) and the status reflects the most recent trigger.
- **Status is first-class and queryable**: the tracker initializes its status by folding any degraded events already in the journal, so a resumed session sees the right degraded state immediately. Games compose this status into their view-models — that is how the player sees it (rendering itself is Layer 3).
- **Replay re-materializes degraded status**: `applyDegradedEvent(status, event)` folds entered/exited events with the same tolerant pattern as `applyDeltaEvent` — foreign or malformed events leave the status unchanged — so games' reducers compose it and replay reproduces live status exactly.
- **Typed errors at the boundary**: `DegradedError` with stable codes — `INVALID_CONFIG` for a bad journal at construction, `INVALID_TRIGGER` for an empty trigger or detail. Degradation itself never throws: reporting and resuming are normal outcomes.
- Degraded-mode event types (`degraded.entered`, `degraded.exited`) are exported as registry definitions that games register alongside the core and turn event types; a forgotten registration fails loudly with the journal's `UNKNOWN_EVENT_TYPE` error.

**Deliberately no turn-loop delta**: the loop already returns per-phase outcomes with `status: 'skipped'` and attempt counts — that is the three-strikes signal. Games observe skipped outcomes and report `three_strikes` themselves, and switch proposal sources (e.g., to a seed bank) by checking `tracker.status.degraded`. Wiring stays with the game; Layer 0 stays decoupled.

Sized for one session: one small module (two event types, one tracker, one fold function), no changes to existing modules, no new dependencies, fully offline tests.

Out of scope (explicit):

- **Budget governor and token accounting** — counting regeneration retries against token budgets is Layer 1; it will *call* `report('budget_exhausted')`.
- **Seed banks and fallback content selection** — Layer 1; degraded mode only exposes the state games switch on.
- **LLM integration, health checks, or detection of any kind** — the tracker records what it is told; it never probes.
- **Automatic wiring into the turn loop** — no loop changes; games map skipped phases to `three_strikes` reports.
- **UI rendering of degraded status** — Layer 3; Layer 0 provides the state and facts.
- **Expiry or auto-resume policies** — resuming is an explicit game decision, journaled as a fact.

## Capabilities

### New Capabilities

- `degraded-mode`: Degradation as first-class, journaled game state — triggers are reported by callers (never detected), transitions are `degraded.entered` / `degraded.exited` journal facts, status is queryable and initializes from the journal, and replay re-materializes degraded status through a tolerant fold.

### Modified Capabilities

- (none — no existing capability changes)

## Impact

- **Code**: new `src/degraded/` module (events, tracker, errors, types) exported from the package root; new vitest suites alongside. No existing module changes.
- **API surface**: sixth public engine API; consumes only the journal. Games assemble: journal (with degraded event definitions registered) + tracker; Layer 1 services report triggers; games render status and switch content sources on it.
- **Dependencies**: none new.
- **Downstream risk**: event payload shapes are journal facts — pinned by tests, additions backward-compatible. No existing behavior changes; this is purely additive.
