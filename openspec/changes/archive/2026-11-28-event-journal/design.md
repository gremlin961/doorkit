# Design

## Context

Scaffold-only repo: toolchain verified (Node 24, ESM, TypeScript strict with NodeNext — relative imports need `.js` extensions — vitest, eslint), no engine code yet. This is the first Layer 0 component; every later Phase 1 change appends to it, and BarneySplat v2's success signal ("full session replayable from the journal with the LLM disabled") rests on it. See proposal.md — Why. Standing constraints from `openspec/config.yaml`: the engine owns all state and outcomes; replay is re-materialization, not re-simulation; DoorKit ships as an npm package consumed by separate game repos, so the public API and the serialization format must be versioned and stable from day one.

## Goals / Non-Goals

**Goals:**

- Dependency-free journal with append / fold / re-materialize / serialize-deserialize / file save-load.
- Envelope and guarantees that downstream Layer 0 changes build on without rework.
- Determinism by construction: no timestamps, no ambient randomness, journal-assigned ordering.
- Rejected proposals journaled as first-class facts, reasons included.

**Non-Goals:**

- LLM integration; ContentProposal schema and Validation Gate (separate roadmap changes).
- Persistence beyond a plain JSON file; no pluggable backend abstraction.
- Snapshots / compaction / fold caching.
- Multi-writer concurrency; async or streaming APIs.
- Owning game-state semantics — reducers belong to games and rules modules.

## Decisions

1. **Generic envelope, registered event types.** Envelope is `{ seq, type, payload }`; a registry maps type name → payload validator. Core ships four built-in types (`state.delta`, `dice.rolled`, `content.accepted`, `content.rejected`); games may register additional types. *Alternative considered:* a closed fixed taxonomy — rejected because games need their own events and later changes own payload semantics (turn-loop owns state-delta shape, randomness-service owns dice context, content-proposal-schema owns proposal shape).

2. **Minimal v1 payload contracts for built-ins.** The journal validates structure; semantic payload shapes belong to the changes that produce those events:
   - `state.delta`: payload must be a JSON object (shape owned by the future turn-loop change).
   - `dice.rolled`: requires `rolls: number[]`, non-empty.
   - `content.accepted`: requires `proposal: object`.
   - `content.rejected`: requires `proposal: object` and `reasons: string[]` with at least one entry — reasons are explicitly part of the resolved fact.
   Later changes may tighten built-in validators, but tightening must keep existing journals loadable or bump the format version (see Risks).

3. **No wall-clock timestamps in the envelope.** Determinism requires the fold's inputs to be exactly the events plus the initial state; a timestamp would force every consumer to special-case it. Games needing time context record game-logical ticks in payloads. *Alternative:* fold-ignored `recordedAt` metadata — rejected for v1; it can be added later without breaking loads because the format is versioned.

4. **Hand-rolled structural validators; zero runtime dependencies.** Validators are pure `(payload) → result` functions enforcing JSON-compatibility (string / number / boolean / null / array / plain object only — no `undefined`, functions, `Date`, maps) plus the per-type required fields from Decision 2. *Alternative:* JSON Schema + ajv — rejected: dependency weight for a published engine package, and the content-proposal-schema change will bring richer validation that slots into the same registry.

5. **The journal holds no game-state cache.** "Current state" is always computed by fold; the journal stores only events. *Alternative:* maintain a cached current state updated on append — rejected: a second source of truth invites cache/journal divergence and complicates deserialization; O(n) folds are fine at v1 session scales (snapshotting is out of scope).

6. **Immutability enforcement.** Appended events are deep-frozen before storage and returned frozen; the event list is exposed read-only. Cheap insurance for the append-only guarantee at v1 scale.

7. **Versioned JSON document format.** `{ "format": "doorkit-journal", "version": 1, "events": [...] }`, pretty-printed with 2-space indent for debuggability. Deserialization validates the format marker, version, sequence continuity, registered types, and payload validators, failing with precise typed errors.

8. **Atomic file writes.** Save writes to a temp file in the target directory, then renames over the destination, so a crash mid-write cannot truncate an existing journal. Load surfaces a missing file as a precise error instead of an empty journal. Uses `node:fs/promises` only.

9. **Error model: one typed error class with stable codes.** A single `JournalError` carrying a stable `code` (`UNKNOWN_EVENT_TYPE`, `INVALID_PAYLOAD`, `INVALID_SEQUENCE`, `BAD_DOCUMENT`, `UNSUPPORTED_VERSION`, `FILE_NOT_FOUND`, …), thrown synchronously. Keeps call sites simple and lets games branch on codes.

10. **Module layout and exports.** `src/journal/`: `types.ts`, `errors.ts`, `registry.ts`, `journal.ts`, `serialize.ts`, `file.ts`, plus a barrel `index.ts` re-exported from `src/index.ts` so games import from the package root. Tests colocated as `src/journal/*.test.ts`.

11. **The determinism test is explicit, not fuzzed.** A dedicated test builds a journal across all four core event types, then asserts deep equality of: the incremental fold, a fold of the serialized-then-deserialized copy, and the from-scratch re-materialization — plus repeat-fold stability. Deterministic fixtures only; no property-based fuzzing in v1.

## Risks / Trade-offs

- [Loose built-in validators could record malformed facts] → Structure and JSON-compatibility are enforced at the boundary; owning changes tighten validators; the registry centralizes validation in one place.
- [Tightening validators later could break old save files] → Rule: validator tightening must stay load-compatible or bump the format `version`; deserialization reports unsupported versions precisely.
- [O(n) re-materialization on every fold in long sessions] → Accepted for v1; snapshots/compaction are explicitly out of scope and can be added behind the same API later.
- [Impure reducers in game code would break determinism] → The journal cannot police reducer purity; the reducer contract (pure, total over registered types) is documented, and the replay-equals-incremental test pattern ships for games to copy.
- [Deep-freeze cost on large payloads] → Negligible at session scale; revisit alongside snapshots if it ever shows.

## Migration Plan

Greenfield module — no migration. Land in one session: types + registry → journal (append / fold / re-materialize) → serialize / deserialize → file save / load → tests including the determinism test → export from the package root. Rollback is reverting the change; nothing else depends on it yet.
