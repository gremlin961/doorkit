# Tasks

## 1. Proposal types

- [x] 1.1 Create `src/proposal/` with `types.ts`: `ContentProposal` (`id?`, `tags`, `preconditions`, `narration`, `effects`), `ProposalCondition` (`path`, `op` enum `eq|ne|lt|lte|gt|gte|exists|missing`, `value?`), `ProposalEffect` (`path`, `op` enum `set|add`, `value`), the validation result type (`{ ok: true } | { ok: false, reasons: string[] }`), and `CONTENT_PROPOSAL_SCHEMA_VERSION = 1`; verify `npm run typecheck` passes.

## 2. Structural validator

- [x] 2.1 Implement `validate.ts`: pure `validateContentProposal(value: unknown)` returning success or the complete list of violation reasons — required fields and types, unknown-field rejection, kebab-case tag rules, condition shape (op enum, comparison ops require `value`, `exists`/`missing` forbid it), effect shape (`set`/`add` with `value`), dot-path grammar (identifier segments, no empty segments or leading digits), and JSON compatibility of every value; verify unit tests cover each rule with both accept and reject cases.

- [x] 2.2 Verify the reason contract in tests: a proposal failing in several fields at once yields one reason per violation (nothing dropped, nothing first-only), repeated validation of the same value yields identical reasons, and the validator never throws on any input (fuzz a grab-bag of garbage values: `null`, numbers, arrays, class instances, cyclic-free junk objects).

## 3. Shared-schema guarantees and package exports

- [x] 3.1 Verify the shared-schema contract in tests: a frozen seed-bank-style entry (id + tags + preconditions + narration + effects) validates verbatim under the same validator as LLM-style output without an id, and a valid proposal round-trips through `JSON.parse(JSON.stringify(...))` and still validates (journal-readiness); verify a test imports the validator and types from the package root.
- [x] 3.2 Re-export the proposal API from `src/index.ts` with module JSDoc stating the contract (one schema for LLM output and frozen seeds; the engine validates and bounds — the LLM never mutates state or decides outcomes); verify `npm run typecheck`, `npm test`, and `npm run lint` all pass.

## Workflow follow-up

- Validate the change with `openspec validate content-proposal-schema` before requesting review.
- Archive the change once approved (`openspec archive content-proposal-schema --yes`), then run `openspec validate --specs --strict`.
- Tick the `content-proposal-schema` line in `ROADMAP.md` after archive.
