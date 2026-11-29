# Tasks

## 1. Degraded-mode events and the status fold

- [x] 1.1 Create `src/degraded/` with `events.ts`: `DEGRADED_ENTERED` / `DEGRADED_EXITED` type constants with registry validators (`entered`: non-empty string `trigger`, optional non-empty string `detail` omitted from the payload when absent; `exited`: empty object) and `applyDegradedEvent(status, event)` — a pure, tolerant fold (foreign types and malformed payloads leave the status unchanged); export `degradedEventDefinitions` for registry assembly; verify unit tests cover each validator's accept/reject cases and the fold's tolerance.

## 2. The tracker

- [x] 2.1 Implement `types.ts` (`DegradedStatus`, `DegradationTracker`, config), `errors.ts` (single `DegradedError` with stable codes `INVALID_CONFIG`, `INVALID_TRIGGER`), and `tracker.ts`: `createDegradationTracker({ journal })` validating config at construction (`INVALID_CONFIG`), initializing status by folding the journal's existing degraded events, `report(trigger, detail?)` validating inputs before journaling (`INVALID_TRIGGER`, nothing journaled on failure) and journaling `degraded.entered` on every report, `resume()` journaling `degraded.exited` only when degraded, and a `status` getter; export the canonical trigger constants `LLM_DOWN`, `BUDGET_EXHAUSTED`, `THREE_STRIKES`; verify tests: report degrades with verbatim triggers (canonical and custom), entered/exited facts, resume-while-normal no-op, report-while-degraded records the new trigger, status initialization from an existing journal, status carries trigger and detail, and the error boundary.

## 3. Package exports and replay composition

- [x] 3.1 Re-export the degraded-mode API from `src/degraded/index.ts` and `src/index.ts` with module JSDoc stating the contract (reported, never detected; transitions are facts; the player sees the status); verify a test imports the tracker from the package root, composes `applyDegradedEvent` into a reducer with `applyDeltaEvent` and `reMaterialize` to show replay reproduces live status, and `npm run typecheck`, `npm test`, and `npm run lint` all pass.

## 4. Full verification

- [x] 4.1 Run `npm test` and review the suite against every scenario in `specs/degraded-mode/spec.md`; verify each scenario maps to at least one named passing test.

## Workflow follow-up

- Validate the change with `openspec validate degraded-mode` before requesting review.
- Archive the change once approved (`openspec archive degraded-mode --yes`), then run `openspec validate --specs --strict`.
- Tick the `degraded-mode` line in `ROADMAP.md` after archive.
