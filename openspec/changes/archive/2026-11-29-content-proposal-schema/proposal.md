# Proposal

## Why

The LLM and the seed bank must speak the same content language: DoorKit's prime directive has the LLM emit structured ContentProposals that the engine validates and bounds, and the seed bank's frozen entries are the same proposals authored ahead of time. No such schema exists yet — the journal can record accepted and rejected proposals, but nothing defines what a proposal is. This change establishes the single ContentProposal schema (tags, preconditions, narration, mechanical effects) so the validation gate, turn loop, seed banks, and later LLM services all share one contract. It generalizes the proven BarneySplat v1 pattern: prose from the model, mechanical effects as typed structured data, sanitization at the boundary.

## What Changes

- Introduce the **ContentProposal schema** — the one proposal shape for both LLM output and frozen seed-bank entries:
  - `tags` — non-empty kebab-case strings for seed-bank lookup and theming;
  - `preconditions` — machine-checkable declarative conditions (dot path + comparison op + operand) the validation gate will evaluate against game state;
  - `narration` — the prose shown to the player (dialogue included);
  - `effects` — mechanical effects as ordered `{ path, op, value }` state operations (`set` / `add`) the turn loop will apply if the proposal is accepted;
  - optional stable `id` (seed entries carry ids; LLM output may omit).
- Provide a **pure structural validator** (`validateContentProposal`) that returns every violation as reasons (not just the first), so rejections can be journaled with precise, complete reasons and LLM output can be debugged in one pass.
- Pin a schema version constant for seed-bank authoring and journal forensics.
- Zero runtime dependencies; proposals are JSON-compatible by construction so they can be journaled verbatim under the existing `content.accepted` / `content.rejected` events.

Sized for one session: one self-contained module (types + validator) and its tests — no other roadmap item depends on unbuilt work here.

Out of scope (explicit):

- **The Validation Gate** — evaluating preconditions against game state, enforcing caps, and deciding accept/reject is the `validation-gate` change; this change only defines and structurally validates the shape.
- **Applying effects** — the turn loop owns turning accepted effects into `state.delta` facts.
- **LLM integration** — streaming JSON extraction, prompt kits, and repair of malformed LLM output beyond structural validation are Layer 1 concerns.
- **Seed-bank storage, lookup, and authoring format** — Phase 3 (`seed-bank-authoring`); this change only guarantees seeds validate as proposals verbatim.
- **Expressiveness beyond v1** — array-index paths, named game-registered predicates, weighted tags, non-state effect targets.
- **Game-specific semantics** — what tags mean, what state paths exist: games own those; the schema is game-agnostic.

## Capabilities

### New Capabilities

- `content-proposal-schema`: The single ContentProposal schema shared by LLM output and frozen seed-bank entries — tags, preconditions, narration, and mechanical effects; pure structural validation returning complete rejection reasons; JSON-compatible by construction.

### Modified Capabilities

- (none — the journal's accepted/rejected events already accept any proposal object)

## Impact

- **Code**: new `src/proposal/` module (types + validator) exported from the package root; new vitest suites alongside. No existing code is modified.
- **API surface**: third public engine API; consumed directly by the validation gate and turn loop (next changes) and by seed-bank authoring (Phase 3).
- **Dependencies**: none new.
- **Downstream risk**: the schema is versioned from day one; tightening structural rules later must stay load-compatible with journaled proposals or bump the schema version.
