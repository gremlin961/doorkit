# Tasks

## 1. Journal types, errors, and event registry

- [x] 1.1 Create `src/journal/` with `types.ts` (event envelope `{ seq, type, payload }`, reducer and fold types, registry types) and `errors.ts` (single `JournalError` with stable codes per design Decision 9); verify `npm run typecheck` passes.
- [x] 1.2 Implement `registry.ts`: event type registry (register / lookup) plus the shared JSON-compatibility payload check (string, number, boolean, null, array, plain object only); verify unit tests reject `undefined`, functions, `Date`, `Map`, and non-plain objects as payloads.
- [x] 1.3 Implement the four built-in validators per design Decision 2 — `state.delta` (JSON object), `dice.rolled` (`rolls: number[]`, non-empty), `content.accepted` (`proposal: object`), `content.rejected` (`proposal: object`, `reasons: string[]` with ≥1 entry); verify unit tests cover each required field, including the empty-reasons rejection.

## 2. Journal core: append, fold, re-materialize

- [x] 2.1 Implement `journal.ts`: `createJournal` with `append` (registry validation, deep-freeze, sequence numbers assigned from 1 in append order, consumer never supplies `seq`) and read-only event access; verify tests for ascending sequence assignment, frozen/immutable stored events, no remove/replace/reorder API surface, and unknown-type / invalid-payload rejection errors.
- [x] 2.2 Implement `fold` (events in sequence order through a consumer-supplied pure reducer from an initial state) and `reMaterialize` (fold all events from scratch); verify tests: sequence-order application, fold purity (journal unchanged, repeated folds deeply equal), and replay-equals-incremental — with the module containing no dice, randomness, or LLM code paths, so replay consumes only recorded events plus the initial state.
- [x] 2.3 Add the deterministic test from design Decision 11: build a journal across all four core event types and assert the incremental fold, a repeat fold, and the from-scratch re-materialization produce deeply equal states; verify the test passes.

## 3. Serialization and file persistence

- [x] 3.1 Implement `serialize.ts`: versioned JSON document (`format: "doorkit-journal"`, `version: 1`, 2-space pretty print) with `serialize` / `deserialize` validating format marker, version, sequence continuity, registered types, and payload validators; verify tests: round-trip preserves events exactly and folds of original and copy are deeply equal (completing the spec's "same journal, same state" scenario), plus one rejection test per error code — bad marker, unsupported version, broken sequence, unknown type, invalid payload.
- [x] 3.2 Implement `file.ts`: `saveJournalFile` (atomic write — temp file in the target directory, then rename) and `loadJournalFile` using `node:fs/promises`; verify tests in temp directories: save/load round-trip equality, missing file raises the precise file-not-found error rather than returning an empty journal, and an existing journal file is left intact by a failed save.

## 4. Package exports and full verification

- [x] 4.1 Re-export the journal API from `src/index.ts` and document the reducer contract (pure, total over registered types; the journal records resolved facts and never adjudicates — the engine owns all state and outcomes) in the module JSDoc; verify `npm run typecheck` and `npm run lint` pass and a test imports the journal from the package root.
- [x] 4.2 Run `npm test` and review the suite against every scenario in `specs/event-journal/spec.md`; verify each scenario maps to at least one named passing test.

## Workflow follow-up

- Validate the change with `openspec validate` before requesting review.
- Archive the change once review requirements are satisfied (`openspec archive event-journal`), then run `openspec validate --specs --strict`.
- Tick the `event-journal` line in `ROADMAP.md` after archive.
