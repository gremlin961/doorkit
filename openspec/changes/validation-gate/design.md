# Design

## Context

The schema (merged) defines and structurally validates proposals; the journal (merged) ships `content.accepted` / `content.rejected` events but nothing produces them yet. The gate is the engine's checkpoint between a proposal and adjudication. BarneySplat v1 proves the shape of the decision this change generalizes: `sanitizeOutcome` validates the model's JSON, clamps it against game rules (Barney cannot die mid-week), and only then does `applyOutcome` touch state — proposal evaluation and state mutation are separate steps. See proposal.md — Why.

## Goals / Non-Goals

**Goals:**

- One synchronous entry point that decides, records, and returns — so callers cannot evaluate without journaling or journal without deciding.
- Complete rejection reasons in a fixed order (schema → caps → legality), mapping directly onto `content.rejected`'s `reasons: string[]`.
- Generic game-legality evaluation: preconditions resolve against any game's state through dot paths, with no game-specific code in the engine.
- Rejection as a normal outcome — never an exception — so degraded-mode flows (Phase 1) and seed-bank fallbacks can reject and move on.

**Non-Goals:**

- Applying effects (turn-loop), sourcing proposals (Layer 1), seed-bank lookup (Phase 3).
- Balance clamping of effect magnitudes; conjunctive/disjunctive condition logic beyond implicit AND.
- Batch/async evaluation; caching or memoizing decisions.

## Decisions

1. **The gate owns the journal append.** Constructed with `{ journal, caps? }`; each `evaluate` appends exactly one `content.accepted` or `content.rejected` event before returning the decision. *Alternative:* return a decision and let callers journal — rejected: the same discipline problem the randomness service solved; "rejected proposals are journaled too" must not depend on caller memory.

2. **Fixed check order: schema → caps → legality, with schema short-circuiting.** A structurally invalid proposal has no trustworthy fields, so caps and preconditions cannot be meaningfully evaluated; its reasons are exactly the schema validator's. Caps and legality both accumulate, so one evaluation reports every problem. *Alternative:* evaluate everything always — rejected: reading fields of a malformed proposal produces misleading secondary errors.

3. **Dot-path accessor over plain objects.** Segments walk object properties; a missing property, a non-object intermediate, or an array (no index paths in v1) resolves to "absent". State is the game's folded state — a plain JSON object. *Alternative:* JSONPath — rejected: dependency weight and grammar far beyond v1 needs; the proposal schema already fixed the path grammar.

4. **Comparison semantics: deep equality for `eq`/`ne`, numbers-only ordering.** `eq`/`ne` compare primitives strictly and objects/arrays deeply (deterministic, total over JSON values). Ordering ops require both operands to be finite numbers; anything else fails the precondition with a reason — an unevaluable condition is not proof of legality, so the safe outcome is rejection, not an error. *Alternative:* lexicographic string ordering — rejected for v1: game thresholds are numeric; adding string ordering later is backward-compatible.

5. **Caps are optional structural limits, validated at construction.** `maxNarrationLength`, `maxTags`, `maxPreconditions`, `maxEffects` — non-negative integers or absent; absent means unconstrained. Invalid caps fail gate creation (`INVALID_CONFIG`), mirroring the randomness service's config validation. Per-path effect-magnitude caps are deliberately excluded: bounding damage/coin grants is game balance, which belongs to rules modules (BarneySplat clamps `score_delta` in its own adjudication).

6. **Rejections of non-object values are journaled with a JSON-safe evidence wrapper.** The journal's `content.rejected` validator requires `proposal` to be a plain object and the payload to be JSON-compatible, so a rejected value that is not a JSON-compatible plain object cannot be recorded verbatim. Rule: record the value verbatim when it is a JSON-compatible plain object; otherwise record `{ received: <value> }` when the value itself is JSON-compatible (numbers, strings, arrays, `null`), or `{ received: <typeof> }` when it is not (functions, `Date`s, symbols). Maximal evidence within the journal's contract; deterministic and total.

7. **State-shape errors throw; proposal problems never do.** `evaluate` requires the state to be a plain JSON object (`INVALID_STATE`) — a non-object state would silently fail every precondition, which is a caller bug, not a game outcome. Proposal values, by contrast, are untrusted input: whatever they are, `evaluate` returns a rejection. One typed `GateError` with stable codes (`INVALID_CONFIG`, `INVALID_STATE`), mirroring the journal and randomness error models.

8. **Decisions carry the validated proposal.** On acceptance the decision includes the proposal as a typed `ContentProposal`, so the turn loop can apply effects without re-validating. The gate never mutates the proposal or the state; evaluation is read-only over state, which keeps it deterministic and replay-safe.

9. **Module layout and exports.** `src/gate/`: `types.ts` (config, caps, decision), `errors.ts` (`GateError`), `paths.ts` (dot-path resolution + deep equality), `gate.ts` (the gate), barrel `index.ts` re-exported from `src/index.ts`. Tests colocated as `src/gate/*.test.ts`, including a scenario-to-test mapping review against the spec.

## Risks / Trade-offs

- [Reason strings are journal facts that games may display] → Formats are deterministic and pinned by tests; they are written to be human-readable audit lines ("preconditions[0] failed: expected gold gte 50, got 25"), and additions never change existing strings.
- [Deep equality cost on large `eq` operands] → Precondition operands are authored content, small at session scale; ordering ops and existence ops are O(1).
- [Numbers-only ordering is limiting] → Deliberate v1 scope; string ordering would be backward-compatible to add.
- [The gate trusts that state reflects the journal's folded truth] → By design: the caller (turn loop) supplies folded state; the gate reads it as given and never folds itself, keeping one source of state.
- [Caps are structural only] → Balance bounding lives with rules modules; the gate's caps catch runaway content (a 10 MB narration, a thousand effects), not game balance.

## Migration Plan

Greenfield module on top of the merged schema and journal — no migration. Land in one session: paths → gate (schema → caps → legality → journal) → tests → package exports. Rollback is reverting the change; nothing else depends on it yet.
