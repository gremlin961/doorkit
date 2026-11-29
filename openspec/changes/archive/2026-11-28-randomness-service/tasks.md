# Tasks

## 1. PRNG, seed derivation, and golden vectors

- [x] 1.1 Create `src/randomness/` with `types.ts` (draw options, draw-record payload shape, service interface) and `errors.ts` (single `RandomnessError` with stable codes `INVALID_SEED`, `INVALID_BANK`, `INVALID_COUNT`, `INVALID_SIDES`, `INVALID_RANGE`, `EMPTY_ITEMS`, `INVALID_CONFIG`, `BAD_DRAW_RECORD`, `REPLAY_MISMATCH` per design Decision 9); verify `npm run typecheck` passes.
- [x] 1.2 Implement `prng.ts`: xoshiro128\*\* core, splitmix32 seeding, FNV-1a over UTF-8 bytes for string seeds and bank names, uint32 seed normalization, and unbiased bounded integers via rejection sampling (design Decisions 2, 3, 6); verify unit tests cover rejection-sampling bounds and that no `Math.random` appears anywhere in `src/`.
- [x] 1.3 Pin the algorithm with a golden-vector test: fixed seeds produce fixed output sequences for the PRNG core, seed normalization, and bank derivation (design Decision 2); verify the vectors are stable across repeated runs and that a deliberately wrong vector fails the test.

## 2. Service: banks, draws, journaling

- [x] 2.1 Implement `service.ts`: `createRandomness({ seed, journal })` with per-bank streams (default bank `default`), argument validation before any randomness or journaling, and `rollDice` / `intInclusive` / `pick` / `shuffle` each appending exactly one `dice.rolled` fact with the draw-record payload `{ kind, bank, rolls, …shape, request? }` (design Decisions 4, 5, 8); verify tests: same seed + same draw sequence reproduce outcomes, different seeds diverge, banks do not interfere, default bank is used when unnamed, and each draw's recorded payload matches the draw (rolls, bank, kind, shape).
- [x] 2.2 Verify the journaling contract in tests: every successful draw appends exactly one `dice.rolled` event; failed calls (bad count, sides, range, empty items, bad bank, bad seed) throw `RandomnessError` with the stable code and leave the journal unchanged; `pick` records the chosen index and `shuffle` records a permutation that maps result positions to original indices.

## 3. Deterministic resume

- [x] 3.1 Implement `restore.ts`: on creation, scan the journal in sequence order for `dice.rolled` events carrying the draw-record shape, group by bank, re-execute each recorded draw shape against a fresh bank stream, and verify the re-executed outcomes equal the recorded `rolls` — mismatch fails creation with `REPLAY_MISMATCH`; events without the draw-record shape are ignored, and a shaped event with an invalid shape fails with `BAD_DRAW_RECORD` (design Decision 7); verify tests: resume-then-draw equals the uninterrupted sequence, wrong seed is detected, and foreign `dice.rolled` events are ignored.

## 4. Package exports and full verification

- [x] 4.1 Re-export the randomness API from `src/index.ts` with module JSDoc stating the engine-authority contract (the service is the engine's only randomness source; engine-owned dice mean the LLM never rolls or decides outcomes — it may only narrate recorded results); verify a test imports the service from the package root and `npm run typecheck` and `npm run lint` pass.
- [x] 4.2 Run `npm test` and review the suite against every scenario in `specs/randomness-service/spec.md`; verify each scenario maps to at least one named passing test, including the fixed-seed balanced-distribution check for unbiasedness.

## Workflow follow-up

- Validate the change with `openspec validate randomness-service` before requesting review.
- Archive the change once approved (`openspec archive randomness-service --yes`), then run `openspec validate --specs --strict`.
- Tick the `randomness-service` line in `ROADMAP.md` after archive.
