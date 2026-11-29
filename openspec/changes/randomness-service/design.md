# Design

## Context

The event journal (merged) ships the built-in `dice.rolled` event type — validator: JSON object with a non-empty array of finite numbers in `rolls` — but nothing produces it, and its design explicitly left the dice payload's semantic shape to this change. The repo is otherwise scaffold-only: Node 24, ESM, strict TypeScript (NodeNext, `.js` relative imports), vitest, zero runtime dependencies. BarneySplat v1's `Math.random()` shuffles are the anti-pattern this change retires. See proposal.md — Why.

## Goals / Non-Goals

**Goals:**

- One seeded, deterministic randomness source for the whole engine; no ambient entropy anywhere in DoorKit core.
- Named banks so subsystems consume randomness independently (adding a random call in feature A must not shift feature B's outcomes).
- Non-bypassable journaling: a draw cannot happen without its fact being recorded.
- Deterministic resume: seed + journal fully determine each bank's position, with integrity verification.
- Golden-vector pinning of the algorithm so old seeds + journals replay identically across package versions.

**Non-Goals:**

- Content seed banks (frozen ContentProposals) — different concept, later roadmap changes.
- Weighted/non-uniform draws, floats, cryptographic strength.
- Persisting the session seed (session-setup owner's job); multiple services on one journal.
- Changing the event journal's spec or validators.

## Decisions

1. **Named banks as independent streams.** Each bank is its own PRNG stream whose seed is derived from (session seed, bank name); the default bank is named `default`. *Alternative:* a single global stream — rejected: any new random call anywhere shifts every later outcome in every feature, which is the classic determinism headache; banks isolate consumption order per subsystem at the cost of one hash per bank.

2. **Algorithm: xoshiro128\*\* seeded via splitmix32; integer-only.** Small, well-studied, passes modern statistical batteries; all-integer arithmetic keeps results identical across platforms. The algorithm is **frozen for v1** and pinned by golden test vectors (fixed seed → fixed output sequence); if it ever changes, it must ship as an explicitly selected new algorithm version so old seeds + journals stay reproducible — never a silent swap. *Alternatives:* `Math.random()` — not seedable, the anti-pattern itself; a PRNG dependency — unnecessary weight for a published engine package.

3. **Seed normalization and bank derivation.** A numeric seed is taken as a uint32; a string seed is hashed with FNV-1a over its UTF-8 bytes. A bank's seed mixes the normalized session seed with the FNV-1a hash of the bank name through splitmix32. Exact constants and mixing are pinned by the golden vectors. `TextEncoder` (Node built-in) provides UTF-8 bytes.

4. **The service owns the journal append.** The service is constructed with `{ seed, journal }` and every successful draw appends exactly one `dice.rolled` fact before the result is returned. *Alternative:* callers journal manually — rejected: forgettable, and "results recorded as journal facts" must not depend on caller discipline. Argument validation happens first, so rejected calls consume no randomness and journal nothing.

5. **Draw-record payload shape (owned here, inside the existing validator).** `{ kind, bank, rolls, …shape, request? }` where `kind` is `dice | int | pick | shuffle`; shape is `count`+`sides`, `min`+`max`, or `itemCount`; `rolls` carries the outcome values — dice faces, the drawn integer, the picked index, or the resulting permutation — and `request` is an optional caller label for auditability. This fits the built-in validator (`rolls` non-empty finite numbers) without touching the journal. `pick` records the index rather than the value because items may be arbitrary game objects, while the index is always JSON and the game knows its own items.

6. **Unbiasedness via rejection sampling.** For a range of size n over 32-bit output: compute `limit = floor(2^32 / n) * n`, draw until the value is below `limit`, then take `value % n`. Expected extra draws ≈ n/2^32 — negligible for game ranges. *Alternative:* plain modulo — rejected: modulo bias systematically favors low faces, unacceptable for the sole source of outcomes.

7. **Resume = re-execute recorded draw shapes, with verification.** On creation, the service scans the journal in sequence order for `dice.rolled` events carrying its draw-record shape, groups them by bank, and re-executes each draw's shape against a fresh bank stream — advancing the generator deterministically — then compares the re-executed outcome values with the recorded `rolls`. Any mismatch fails creation with a precise error (wrong seed or altered journal). Re-simulation is not happening: outcomes are read from the journal; only the generator's position is reconstructed, and the verification turns that reconstruction into an integrity check. *Alternative:* store the PRNG internal state in each payload — rejected: leaks implementation detail into every fact and couples events to the algorithm; re-execution is O(total draws), trivial at session scale. Draw records without the service's shape (foreign `dice.rolled` events a game appended itself) are ignored.

8. **Every successful call journals exactly one fact.** `pick` and `shuffle` therefore require non-empty items (the built-in validator requires non-empty `rolls`); shuffling or picking from a one-element array consumes no randomness but still records its (trivial) fact. Uniform invariant, easy to spec and test.

9. **Error model: one typed error class with stable codes.** `RandomnessError` with codes `INVALID_SEED`, `INVALID_BANK`, `INVALID_COUNT`, `INVALID_SIDES`, `INVALID_RANGE`, `EMPTY_ITEMS`, `INVALID_CONFIG` (a config whose journal is not a DoorKit journal), `BAD_DRAW_RECORD` (a draw-record-shaped event with an invalid shape), `REPLAY_MISMATCH` (resume verification failure) — mirroring the journal's `JournalError` pattern so call sites branch on codes uniformly.

10. **Module layout and exports.** `src/randomness/`: `types.ts`, `errors.ts`, `prng.ts` (xoshiro128\*\* + splitmix32 + FNV-1a + rejection sampling), `service.ts` (banks, draws, journaling), `restore.ts` (resume scan + verification), barrel `index.ts` re-exported from `src/index.ts`. Tests colocated as `src/randomness/*.test.ts`, including a golden-vector suite and a determinism suite (same seed → same outcomes; banks independent; resume equals uninterrupted run).

## Risks / Trade-offs

- [Silent algorithm or derivation change would break old sessions' reproducibility] → Golden vectors pin the algorithm, seed normalization, and bank derivation; the v1-freeze rule is documented on the public API.
- [Statistical tests could be flaky] → All distribution assertions run on fixed seeds, so samples are deterministic; loose bounds only guard against gross bias (e.g., rejection-sampling regressions).
- [Resume trusts payload shape to re-execute draws] → Shape fields are validated during the resume scan (`BAD_DRAW_RECORD`), and outcome verification catches wrong seeds or tampered journals.
- [Two services on one journal would double-record draws] → Out of scope and documented: one service per session journal; the turn-loop change will own session assembly.
- [Bank-name hashing collides] → 32-bit FNV-1a collisions are astronomically unlikely for the handful of banks a game uses; the seed derivation mixes in the session seed, and a collision would only merge two banks' streams, detected by ordinary determinism tests.

## Migration Plan

Greenfield module on top of the merged journal — no migration. Land in one session: prng + golden vectors → service (banks, draws, journaling) → resume/restore → package exports → full verification. Rollback is reverting the change; nothing else depends on it yet.
