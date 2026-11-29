# Proposal

## Why

DoorKit's prime directive — "the LLM proposes; the engine validates and bounds" — requires that the engine owns all state and outcomes, and that every resolved fact (state deltas, dice results, content decisions, rejected LLM proposals with reasons) is recorded in an append-only journal. The journal is the foundation of Layer 0: replay is re-materialization from recorded facts, never re-simulation, which is what makes sessions deterministic, auditable, and resumable. Every later Phase 1 component (randomness service, turn loop, validation gate, degraded mode) and the BarneySplat v2 success signal ("full session replayable from the journal with the LLM disabled") depend on it, so it must land first.

## What Changes

- Introduce the **event journal**: an append-only, ordered journal of typed events recording resolved facts. Event categories supported from day one:
  - state deltas (engine-adjudicated state changes),
  - dice results (engine-owned outcomes, recorded as facts),
  - content decisions (accepted content),
  - rejected proposals, including the rejection reasons.
- Provide the journal API: `append` (with strict sequence assignment and validation), `fold` into current state, re-materialize from scratch (`replay = fold over all events from the initial state`), and `serialize`/`deserialize` (JSON) for save/resume.
- Guarantee and test determinism: the same journal always folds to the same state. Events carry no wall-clock timestamps or ambient randomness; ordering is the journal-assigned sequence number.
- Ship a thin JSON-file save/load convenience (plain JSON file per session is the fixed v1 medium).
- This is the first engine code in the package; the toolchain placeholder in `src/index.ts` remains until later changes replace it.

Sized for one session: a single self-contained module with no new dependencies and its tests — no other roadmap item depends on unbuilt work here.

Out of scope (explicit):

- **LLM integration** — the journal is LLM-agnostic; rejected-proposal events carry reasons as plain data. ContentProposal schema and validation gate are separate roadmap changes.
- **Persistence backends beyond JSON files** — no SQLite, no network/object storage, no pluggable backend abstraction.
- **Journal compaction / snapshots** — append-only growth; re-materialization from scratch is the v1 replay model.
- **Concurrent/multi-writer appends** — single-writer, synchronous API.
- **Game-specific event semantics** — the journal defines the envelope and mechanics; games register their own event types and supply their own fold/reducer functions.

## Capabilities

### New Capabilities

- `event-journal`: Append-only journal of resolved facts as typed events — strict ordering and append-only guarantees, fold into current state, deterministic re-materialization from scratch, and JSON serialize/deserialize with validation on load.

### Modified Capabilities

- (none — no specs exist yet; this is the project's first capability)

## Impact

- **Code**: new `src/journal/` module (envelope, event type registry, journal, fold, serialization) exported from the package root; new vitest suites alongside. No existing code is modified or removed.
- **API surface**: first public engine API of the npm package; later Layer 0 changes (`randomness-service`, `turn-loop`, `validation-gate`, `degraded-mode`) will append to this journal, so its envelope and guarantees are foundational and kept minimal.
- **Dependencies**: none new (Node built-ins + existing dev tooling only).
- **Downstream risk**: serialization format is versioned from day one so save/resume files remain loadable as the event taxonomy grows.
