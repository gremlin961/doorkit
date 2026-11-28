# AGENTS.md — DoorKit

Deterministic game engine for retro BBS door games. PRIME DIRECTIVE: **"The LLM proposes; the engine validates and bounds."** The LLM emits structured ContentProposals; the engine validates them (schema, game legality, caps) and adjudicates. The LLM never rolls dice, never mutates state, never decides outcomes — except where a game's rules module delegates adjudication to engine-owned dice, in which case the LLM only narrates the rolled result.

Read `openspec/config.yaml` before designing anything — it carries the architecture (Layers 0–3), key decisions, non-goals, and constraints. `ROADMAP.md` is the ordered change queue (Phases 1–5, one OpenSpec change per line).

## Status

Scaffold only: tooling verified, no engine code yet. Engine code lands via OpenSpec changes from `ROADMAP.md` — don't invent structure ahead of them.

## Environment

- `node`/`npm`/`openspec` are ONLY on PATH via nvm. Prefix shell commands:
  `export PATH="$HOME/.nvm/versions/node/v24.16.0/bin:$PATH"`
- Node 24, ESM (`"type": "module"`), TypeScript strict, vitest. Relative imports need `.js` extensions (NodeNext resolution).

## Commands

- `npm run typecheck` — `tsc --noEmit`; run before every commit.
- `npm test` — vitest, fully offline (no services, no LLM).
- `npm run lint` — eslint flat config.
- `openspec validate --specs --strict` after spec changes.

## Architecture invariants (do not break)

- The engine owns ALL state and outcomes. The event journal records RESOLVED FACTS (dice results included); replay is re-materialization, not re-simulation; rejected LLM proposals are journaled too.
- Seed bank and LLM speak the SAME ContentProposal schema — seeds are frozen proposals (tags, preconditions, narration, mechanical effects).
- Degraded mode (LLM down / broke / three strikes) is a first-class game state the player sees, not an error path. The budget governor counts regeneration retries against token budgets.
- UI is server-rendered htmx terminal UI (CRT theme, per-game theming via CSS custom properties). Never React/SPA. Games write zero UI code by default.
- Games are SEPARATE repos consuming the published npm package — no game-specific code lives here.

## BarneySplat v1 (read-only reference)

`/Users/rkiles/git/barney-splat` is the untouched v1 implementation. Read it for proven patterns (streaming JSON extraction, sanitization, censored-refusal flow) — **never modify it**. BarneySplat v2 (new repo) is the first consumer and the v1 success signal: playable end-to-end on the published package, full session replayable from the journal with the LLM disabled.

## LLM access

Any OpenAI-compatible endpoint, config-driven via env: `LLM_BASE_URL`, `LLM_API_KEY`, `LLM_MODEL`. `.env` is gitignored — keys never enter tracked files.

## OpenSpec workflow

- `openspec/config.yaml` holds project context + artifact rules: proposals must state what is out of scope; every change must be completable in one session; specs are strict-validated.
- New work: `openspec propose "<change>"` → implement its tasks → `openspec archive <change-id>` (folds spec deltas into `openspec/specs/`).
