# Design

## Context

The journal (merged) records `content.accepted` / `content.rejected` events carrying a `proposal` object; the randomness service (merged) owns outcomes. Nothing yet defines the proposal itself. BarneySplat v1 proves the pattern this schema generalizes: the LLM returns prose plus typed mechanical fields (`verdict`, `score_delta`, `status_changes`), and `sanitizeOutcome` validates at the boundary — clamping numbers, whitelisting enums, dropping junk — while game legality stays engine-owned (e.g., Barney cannot die mid-week; the engine downgrades the proposal). See proposal.md — Why.

## Goals / Non-Goals

**Goals:**

- One proposal shape for LLM output and frozen seeds — the same validator, the same rules, no conversion layer.
- Preconditions expressive enough for real game legality (stat thresholds, flags) yet declarative, so the validation gate can evaluate them without game-specific code.
- Effects as a small, ordered state-operation vocabulary the turn loop can apply mechanically.
- Complete, precise rejection reasons — the journal's `content.rejected` events carry `reasons: string[]`, so validation should fill that list exactly.

**Non-Goals:**

- Evaluating preconditions or applying effects (validation-gate and turn-loop changes).
- LLM plumbing: streaming extraction, prompt kits, output repair.
- Seed-bank storage/lookup/authoring.
- A condition language beyond flat comparisons (no conjunctions/disjunctions in v1 — a proposal's preconditions are implicitly ANDed; anything richer is a named-predicate extension).

## Decisions

1. **Flat proposal with four canonical fields plus optional `id`.** `tags`, `preconditions`, `narration`, `effects` — exactly the roadmap's list; dialogue lives inside `narration` (v1 keeps one prose field, as BarneySplat's `outcome` string does). `id` is optional: seeds carry stable ids for lookup, LLM output usually will not, and the engine never requires one. *Alternative:* separate narration/dialogue fields — rejected for v1: games can format dialogue in prose; splitting later is a versioned schema change.

2. **Preconditions: declarative `{ path, op, value }` comparisons, implicitly ANDed.** Ops `eq, ne, lt, lte, gt, gte, exists, missing`. The gate evaluates them against game state through a dot-path accessor; a proposal is legal only if all preconditions hold. *Alternatives:* named game-registered predicates — rejected for v1: they break seed self-containment (a frozen seed would depend on registered code); freeform expression strings — rejected: eval-shaped, not machine-checkable without a parser. The op enum is the deliberate extension point.

3. **Effects: ordered `{ path, op, value }` with ops `set` and `add`.** `set` assigns; `add` adds to a numeric (negative values subtract, covering BarneySplat's `score_delta` and damage/healing alike). Order matters and is preserved. *Alternative:* a mutable patch object — rejected: key order ambiguity and no way to express two operations on one path.

4. **Paths: dot-separated identifier segments, no array indexing in v1.** `hp`, `player.gold`, `quest.stage`. BarneySplat addresses cast members by name (content-addressed, stable), not index — game state that is a collection should be keyed by name/id in the state shape, which the path grammar supports naturally (`cast.barney.status`). Array indices (`cast[2]`) are deferred: they make seeds brittle. *Alternative:* JSONPath — rejected: dependency weight and far more grammar than v1 needs.

5. **Tags: kebab-case (`[a-z0-9-]`, no leading/trailing hyphen).** Deterministic matching for seed-bank lookup beats permissive free text; normalization (trim/lowercase) is rejected in favor of rejecting malformed tags — the schema should not silently rewrite content.

6. **Unknown fields rejected.** The schema is exact, not open: typos (`narration` vs `naration`) become validation errors instead of silently dropped content. *Alternative:* ignore unknown fields — rejected: silent data loss for LLM output and seeds alike; loosening later is backward-compatible, tightening is not.

7. **Validation is a pure function returning `{ ok } | { ok: false, reasons }` — every violation, not the first.** Mirrors the journal's `PayloadValidation` result pattern (no throwing), and maps directly onto `content.rejected`'s `reasons: string[]`. Purity keeps it usable inside the gate, in tests, and on journaled payloads during replay. *Alternative:* throw-on-first-error — rejected: one-pass debugging of malformed LLM output and complete rejection reasons are both first-class needs.

8. **Schema version constant (`CONTENT_PROPOSAL_SCHEMA_VERSION = 1`).** Seed banks and journal forensics can pin what they were authored against. Tightening structural rules later must stay load-compatible with journaled proposals or bump the version.

9. **Module layout and exports.** `src/proposal/`: `types.ts` (proposal, condition, effect, validation-result types), `validate.ts` (the pure validator), barrel `index.ts` re-exported from `src/index.ts`. Tests colocated as `src/proposal/*.test.ts`. No runtime dependencies.

## Risks / Trade-offs

- [Flat comparisons cannot express every game's legality rules] → Accepted for v1: thresholds and flags cover the seed-bank cases; the op enum and a future named-predicate extension are the escape hatches, and the gate can always reject on game-specific grounds the schema cannot express.
- [Strict unknown-field rejection could reject LLM output with harmless extras] → Deliberate: the gate's rejection flow (journaled, with reasons) is the correct response to schema drift; a Layer 1 service can strip known-harmless fields before validating if a game wants leniency.
- [Dot paths couple proposals to game state shapes] → That coupling is the point (preconditions and effects must address something), but it is generic addressing: games own their state shapes, and the schema only fixes the path grammar.
- [No narration length cap at the schema level] → Caps are the validation gate's configurable concern, not a hard-coded structural rule; the schema only requires a non-empty string.

## Migration Plan

Greenfield module — no migration. Land in one session: types → validator → tests → package exports. Rollback is reverting the change; nothing else depends on it yet.
