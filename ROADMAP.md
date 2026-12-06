# DoorKit Roadmap

Ordered change queue for v1 — one OpenSpec change per line, built roughly in
this order. Every change must be completable in a single session and state
what is out of scope. Standing constraints live in `openspec/config.yaml`.

## Phase 1 — Layer 0 core (deterministic, no LLM, fully offline-testable)

- [x] `event-journal` — append-only journal of RESOLVED FACTS (dice results included); rejected LLM proposals journaled too; replay is re-materialization, not re-simulation.
- [x] `randomness-service` — engine-owned dice / Randomness Service with seed banks; the only source of outcomes.
- [x] `content-proposal-schema` — the single ContentProposal schema (tags, preconditions, narration, mechanical effects) shared by LLM output and frozen seed-bank entries.
- [x] `validation-gate` — validate proposals against schema, game legality, and caps before adjudication.
- [x] `turn-loop` — turn loop with declared phases; code owns the structure, never the LLM.
- [x] `degraded-mode` — LLM down / broke / three strikes is a first-class game state the player sees, not an error path.

## Phase 2 — Layer 1 content services (behind interfaces)

- [x] `narrator-service` — narration through the ContentProposal pipeline.
- [x] `npc-actor-service` — NPC behavior proposals, validated by the gate.
- [ ] `scribe-service` — record-keeping / summarization service.
- [ ] `budget-governor` — token budgets; regeneration retries count against them; silent seed-bank degradation when exhausted.

Director is deliberately deferred until a second game needs it.

## Phase 3 — Layer 2 game module framework

- [ ] `game-manifest` — a game = manifest + rules module + prompt kit + seed bank + NPC dossiers; prove "a new game is mostly content and config".
- [ ] `rules-module-contract` — rules modules adjudicate; may delegate outcomes to engine-owned dice, after which the LLM only narrates the result.
- [ ] `seed-bank-authoring` — authoring format for frozen proposals (same schema as LLM output).

## Phase 4 — Layer 3 platform shell + UI standardization

- [ ] `view-model-render-contract` — versioned view-model render contract owned by DoorKit; games write zero UI code by default.
- [ ] `sse-transport` — standardized SSE transport for live turn updates.
- [ ] `htmx-terminal-ui-kit` — server-rendered htmx terminal UI kit: CRT theme, per-game theming via CSS custom properties, overridable partials. Never React/SPA.
- [ ] `platform-shell` — hosting, accounts, daily-turn economy, leaderboards.

## Phase 5 — Publish & first consumer

- [ ] `npm-publish` — DoorKit published as a versioned npm package.
- [ ] `barneysplat-v2` — first consumer game (separate repo): playable end-to-end on the published package; full session replayable from the journal with the LLM disabled.
