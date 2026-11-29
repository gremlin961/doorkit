# Tasks

## 1. Path resolution and comparison semantics

- [x] 1.1 Create `src/gate/` with `types.ts` (gate config, caps, decision), `errors.ts` (single `GateError` with stable codes `INVALID_CONFIG`, `INVALID_STATE`), and `paths.ts`: dot-path resolution over plain objects (missing property, non-object intermediate, or array index → absent) plus deep equality over JSON values (primitives strict, objects/arrays deep); verify `npm run typecheck` passes and unit tests cover resolution and equality edge cases.

## 2. The gate: schema → caps → legality → journal

- [x] 2.1 Implement `gate.ts`: `createValidationGate({ journal, caps? })` with caps validated at construction (`INVALID_CONFIG` for negative or non-integer caps) and `evaluate(proposal, state, options?)` that requires a plain JSON-object state (`INVALID_STATE`), then decides in the fixed order — schema validation (short-circuit), caps, preconditions — and appends exactly one `content.accepted` or `content.rejected` event before returning the decision; rejected non-JSON-object values are journaled through the JSON-safe evidence wrapper (design Decision 6); verify tests: acceptance and rejection decisions, reason completeness and order, and the journaled payloads for both event types.
- [x] 2.2 Verify legality evaluation in tests: comparison ops against state values (met and unmet, with reasons naming the precondition), missing paths, numbers-only ordering, `exists`/`missing` presence ops, deep-equality `eq` on objects, and that evaluation never mutates the state (deep-equal before/after) and never throws on any proposal value (garbage grab-bag).
- [x] 2.3 Verify caps in tests: each cap rejects an over-cap proposal with a reason naming the cap, unset caps constrain nothing, and multiple violations accumulate into one rejection.

## 3. Package exports and full verification

- [x] 3.1 Re-export the gate API from `src/index.ts` with module JSDoc stating the checkpoint contract (the gate validates and bounds before adjudication; the LLM never mutates state or decides outcomes — the gate only decides and records, the turn loop applies); verify a test imports the gate from the package root and `npm run typecheck`, `npm test`, and `npm run lint` all pass.
- [x] 3.2 Run `npm test` and review the suite against every scenario in `specs/validation-gate/spec.md`; verify each scenario maps to at least one named passing test.

## Workflow follow-up

- Validate the change with `openspec validate validation-gate` before requesting review.
- Archive the change once approved (`openspec archive validation-gate --yes`), then run `openspec validate --specs --strict`.
- Tick the `validation-gate` line in `ROADMAP.md` after archive.
