# Design

## Context

The Narrator (`src/narrator/`) established the Layer 1 service shape: a stateless async proposal source that assembles prompts (game voice + engine-owned JSON contract; directive + state + rejection feedback), makes exactly one completion call per attempt, returns the extracted JSON unmodified, and declines on every LLM failure — reporting `llm_down` to the optional degradation tracker on transport failures only. The turn loop already awaits async sources, so no loop change is needed. The `llm-client` seam provides `LlmClient`, `extractJSON`, and env-driven config; the validation gate is the sanitizer. This change mirrors that shape for NPC behavior: the difference is *who* speaks (a persona, not a narrator) and *what* is proposed (behavior — dialogue and attempted state changes — not scene narration). BarneySplat v1 is not consulted further: its NPC logic predates the gate and has nothing to add beyond what the Narrator already ported.

## Goals / Non-Goals

**Goals:**
- The NPC Actor as a drop-in sibling of the Narrator: same propose contract, same failure taxonomy, same "gate is the sanitizer" discipline, same offline testability.
- Per-NPC identity without touching the turn loop or the `ProposalRequest` shape.
- One shared engine-owned JSON contract for all LLM-facing content services, extracted to the module that owns the schema.
- Prompt assembly that makes the behavior-vs-narration distinction explicit to the model without giving it any engine authority.

**Non-Goals:**
- Budget accounting, seed banks/fallback selection, streaming, UI (see proposal out-of-scope).
- Any dossier *authoring format* — the dossier is a game-authored string; Layer 2's `game-manifest` will define how dossiers are authored and compiled.
- NPC memory or cross-turn actor state — the actor stays stateless; dynamic NPC facts are game state.
- Any turn-loop, gate, journal, or llm-client change.

## Decisions

### D1. Per-NPC actor instances; the dossier is config; routing is the game's source function

How per-NPC identity reaches the prompt — three options considered:

- **(a) Per-NPC actor instances, dossier in config (chosen).** `createNpcActor({ client, dossier, prompts, ... })` builds one actor for one NPC; a game with several NPCs creates one per NPC and routes the loop's per-phase requests with a plain source function, e.g. `source: (request) => actors.get(request.phase)!.propose(request)`.
- **(b) NPC-scoped request wrapper** — a `NpcProposalRequest` extending `ProposalRequest` with an `npc` field, one actor instance consulting it. Rejected: the loop knows nothing of the wrapper, so the game must still build it per request inside its source function — the wrapper adds a type without adding capability, and the actor could no longer be used directly as a `ProposalSource`.
- **(c) Dossier-in-config keyed by phase** — one actor instance holding a dossier registry, selecting by `request.phase`. Rejected: it couples the actor to phase-naming conventions, breaks when two NPCs share a phase or one NPC acts in several phases, and moves routing *into* the engine module that must stay game-agnostic.

(a) wins because it matches the Narrator's one-instance-per-voice pattern exactly (dossier : actor :: system prompt : narrator), keeps `propose(request)` source-shaped so an actor plugs into the loop with zero glue beyond the routing function, and keeps the engine free of NPC registries. The cost — one instance per NPC — is trivial: actors are stateless and cheap. The dossier is a non-empty string, opaque to the engine; the actor places it in the system prompt without interpreting it. Layer 2's authoring format will compile into this string.

Dynamic NPC facts (mood, disposition, knowledge) are *state*, not identity: they live in game state and reach the prompt through `request.state`, which the engine owns. An actor that remembered disposition between calls would own state — a prime-directive violation and a replay hazard.

### D2. One shared contract text, extracted to the proposal module

The engine-owned `PROPOSAL_JSON_CONTRACT` moves from `src/narrator/prompts.ts` to `src/proposal/contract.ts` — the module that owns the ContentProposal schema — and the Narrator re-exports it, so every existing import keeps working. The text is byte-identical. Alternatives: duplicating the block per service (rejected: two texts describing one schema is exactly the drift the contract exists to prevent; the schema is identical, so nothing justifies a second text) or parking it in `src/llm/` (rejected: `llm-client` is transport-only by its own spec — prompt material there would muddy the seam's one job). The `content-proposal-schema` spec delta records the sharing as a requirement of the schema capability: one canonical contract text, carried by every LLM-facing content service. The Scribe will reuse it the same way.

### D3. What distinguishes behavior from narration in prompt assembly

Three prompt-level differences, all engine- or game-owned, none model-adjudicating:

1. **Dossier persona in the system prompt** (game-owned): the actor's system prompt is world voice → dossier → engine blocks. The Narrator speaks *about* the world; the actor speaks *as* someone in it. The dossier carries identity, voice, wants, and behavioral bounds — the game's lever for NPC personality.
2. **Engine-owned behavior framing** (new, small, fixed): a short block stating that the model proposes what the NPC says and attempts — dialogue in `narration`, attempted state changes in `effects` — and that the engine validates and bounds every effect before applying it. This is the prime directive restated at the prompt level: it frames effects as *attempts the engine disposes of*, not outcomes the model declares. It is engine-owned (appended after the dossier, before the contract) so games cannot soften it.
3. **Per-request behavior directives** (game-owned): `prompts.directive(request)` says what behavior to propose now ("It is the goblin's action phase; the party just kicked down the door. Propose the goblin's behavior."). The user prompt is otherwise identical to the Narrator's: directive + state JSON + rejection feedback on retries.

The output shape is *not* a difference: an NPC behavior proposal is a plain ContentProposal — dialogue lives in `narration`, mechanical consequences in `effects` — validated by the same gate under the same schema and caps. No new fields, no `npc` field on the proposal; which NPC proposed it is the game's routing knowledge, and the gate's optional `request` label is available to callers for auditability.

### D4. The Narrator's runtime discipline is copied verbatim — including what it does *not* do

`propose` makes one completion call, extracts with `extractJSON`, and returns the candidate unmodified or `null`. Transport failure (`http`/`network`/`empty`) or a rejecting client promise reports `llm_down` with detail to the optional tracker and declines; refusal and unparseable output decline without touching the tracker. As in the Narrator, `isRefusal` is not consulted at runtime: refusals and unparseable output decline identically (no in-process retry, no nudge), so the distinction is unobservable at this boundary and calling the predicate would change nothing. Construction validates config and throws the typed `NpcActorError('INVALID_CONFIG')`; `propose` never throws. No gate calls, no journal access, no retries, no memory.

## Risks / Trade-offs

- **Per-NPC instances mean the game owns routing** — a phase routed to the wrong actor gets the wrong persona, and nothing in the engine catches it. → Accepted: routing is one plain function in game code, visible and testable there; an engine-side NPC registry would add coupling to save the game three lines. The integration test demonstrates the routing pattern.
- **The dossier is opaque prose** — a game can write a dossier that contradicts the engine's framing or asks for outcomes the model must not declare. → Accepted for v1: the engine-owned framing and contract come *after* the dossier in the system prompt, and the gate bounds whatever the model emits regardless of what the dossier asked for. Dossier linting/structure is Layer 2.
- **Contract extraction touches the Narrator module** — a regression there would break narration. → Mitigated: the text is byte-identical, the re-export keeps the public surface, and the existing narrator suite runs unchanged.

## Migration

Purely additive. The only change to existing code is where the contract constant lives (narrator re-exports it; text identical). No journal format changes; no API breaks; replay unaffected.

## Open Questions

- None.
