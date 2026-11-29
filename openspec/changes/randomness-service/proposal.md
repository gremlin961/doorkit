# Proposal

## Why

DoorKit's prime directive — "the LLM proposes; the engine validates and bounds" — requires that outcomes come from the engine alone. The engine currently has a `dice.rolled` journal event type but nothing that produces it; a game left to its own devices would reach for `Math.random()` (the BarneySplat v1 pattern), which is ambient, unseedable, and unreplayable. The Randomness Service is the engine-owned source of outcomes: seeded, deterministic, banked, and journaled — every outcome becomes a recorded fact, and sessions stay replayable from the journal alone.

## What Changes

- Introduce the **Randomness Service**: the engine's only source of randomness and outcomes, constructed with an explicit session seed and the event journal.
- **Seed banks**: named, independent deterministic streams derived from the session seed and bank name (a default bank plus any named banks), so one subsystem's consumption order never shifts another subsystem's outcomes.
- **Draw primitives**, all drawing from the banks:
  - `rollDice(count, sides)` — unbiased dice, individual rolls plus total;
  - `intInclusive(min, max)` — unbiased integer in a closed range;
  - `pick(items)` — uniform choice, journaled as the chosen index;
  - `shuffle(items)` — Fisher–Yates, journaled as the resulting permutation.
- **Every draw is a journal fact**: each successful draw appends exactly one `dice.rolled` event recording the outcome values, the bank, the draw kind, and the draw shape needed to re-execute it; failed calls record nothing.
- **Deterministic resume**: a service created against a journal containing prior draws positions each bank by re-executing the recorded draw shapes and verifying they reproduce under the seed — a wrong seed or altered journal fails creation with a precise error.
- Typed error model (`RandomnessError` with stable codes); invalid arguments never consume randomness or journal anything.

Sized for one session: one self-contained module layered on the existing journal, no new dependencies, fully offline tests.

Out of scope (explicit):

- **Content seed banks** — "seed bank" here means randomness streams; the bank of frozen ContentProposals is the `content-proposal-schema` and `seed-bank-authoring` roadmap items.
- **LLM integration** — none; pure engine code, fully offline-testable. (Later, a rules module may delegate adjudication to this service, after which the LLM only narrates the rolled result — that wiring is not part of this change.)
- **Weighted / non-uniform distributions and floating-point draws** — uniform integer outcomes only in v1.
- **Cryptographic or security-sensitive randomness.**
- **Persisting the session seed** — the seed is an explicit input; session setup (turn-loop / platform shell) owns storing it alongside the journal.
- **Changing the journal's built-in event validators** — the `dice.rolled` payload's semantic shape is owned here, but the event-journal spec and validator stay untouched.
- **Multiple services sharing one journal** — one service per session journal.

## Capabilities

### New Capabilities

- `randomness-service`: Engine-owned, seeded, banked randomness — the only source of outcomes; deterministic draws per seed and bank; every draw recorded to the journal as a `dice.rolled` fact; unbiased primitives (dice, range integers, pick, shuffle); deterministic resume from a journal with seed verification.

### Modified Capabilities

- (none — the service only appends events under the existing event-journal contract)

## Impact

- **Code**: new `src/randomness/` module (PRNG, bank seed derivation, service, resume) exported from the package root; new vitest suites alongside. No existing code is modified.
- **API surface**: second public engine API; consumes the journal's `append` API and `DICE_ROLLED` event type. The `dice.rolled` payload gains its owned semantic shape (kind, bank, draw shape) within the existing validator. Later Layer 0 changes (turn-loop, degraded mode) and games build on this.
- **Dependencies**: none new (Node built-ins + existing dev tooling only).
- **Downstream risk**: the PRNG algorithm and seed derivation are pinned by golden test vectors — they must never change silently, or old seeds + journals would replay differently.
