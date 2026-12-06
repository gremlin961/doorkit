# Proposal

## Why

The Narrator proved the Layer 1 pattern: an LLM-backed content service that adapts completions into proposal candidates and lets the turn loop's gate decide. But narrated worlds feel dead when the NPCs only exist in prose — games need NPCs that *act*: speak in their own voice, take sides, and move state. The NPC Actor is the second Layer 1 content service: it turns LLM output into NPC behavior proposals (dialogue, actions, mechanical effects) and pushes them through the exact same validation gate, reusing the `llm-client` seam that exists precisely so services like this don't rebuild transport, extraction, or refusal handling.

## What Changes

- **New `npc-actor-service` capability** — the NPC Actor, a stateless async proposal source:
  - `createNpcActor({ client, dossier, prompts, degradation?, maxTokens?, temperature? })` → `propose(request)` — one LLM call per attempt; the extracted JSON object returned unmodified as the candidate (the gate is the sanitizer) or `null` to decline the attempt.
  - Prompt assembly: the game's world voice, the NPC's dossier persona (game-supplied identity block: who they are, how they speak, what they want, how far they'll go), an engine-owned behavior-framing block (propose what the NPC says and attempts; the engine validates and bounds every effect), and the engine-owned JSON contract describing the ContentProposal schema. The user prompt carries the game's behavior directive for the request, the current state as JSON, and the previous rejection reasons on retries.
  - Failure taxonomy identical to the Narrator's — transport failure, refusal, unparseable output all decline with `null` and never throw; a transport failure (including a rejecting client promise) additionally reports the canonical `llm_down` trigger, with detail, to the optional degradation tracker; refusals and unparseable output never touch the tracker.
  - The actor owns no state, calls no gate, journals nothing, retries nothing — the turn loop remains the single checkpoint that validates, journals, and applies.
- **Per-NPC identity via per-NPC instances** — the dossier lives in the actor's config; a game creates one actor per NPC and routes phases to actors with a plain source function (`(request) => actors.get(request.phase).propose(request)`). No turn-loop change, no new request wrapper, no dossier registry inside the engine. Dynamic NPC facts (mood, disposition, knowledge) are game state — they reach the prompt through `request.state`, which the engine owns, not through actor memory.
- **Modified `content-proposal-schema` capability** — the engine-owned output-contract text (`PROPOSAL_JSON_CONTRACT`) moves from `src/narrator/prompts.ts` to the proposal module (`src/proposal/contract.ts`) as the single shared contract for every LLM-facing content service; the Narrator re-exports it unchanged. The contract text is identical — one schema, one contract, zero drift between services.
- **Reuses `llm-client` unchanged** — injects `LlmClient`, uses `extractJSON`, forwards maxTokens/temperature; no transport, extraction, or refusal-detection code is rebuilt. (As in the Narrator, `isRefusal` is not consulted at runtime: refusals and unparseable output decline identically, so the distinction is unobservable at this boundary.)

Sized for one session: one small new module (`src/npc-actor/`, mirroring `src/narrator/`), one constant extraction, root exports, and fully offline tests. No new dependencies, no breaking changes, no turn-loop changes.

Out of scope (explicit):

- **Budget governor and token accounting** — the later Phase 2 change; retries it counts are the loop's, already journaled as attempts.
- **`scribe-service`** — its own change; it will reuse `llm-client` and the shared contract the same way.
- **Seed banks and fallback content selection** — later Phase 2; the actor declines on failure and the loop skips, per degraded mode.
- **NPC dossier authoring formats** — Layer 2 (`game-manifest`); v1 takes the dossier as a game-authored string in the actor's config, opaque to the engine.
- **Turn-loop changes** — none needed: the loop already awaits async sources (`narrator-service`), and per-NPC routing is a plain source function the game writes.
- **NPC memory, relationships, or cross-turn actor state** — the actor is stateless; dynamic NPC facts are game state in `request.state`. Any NPC-state conventions belong to Layer 2.
- **Streaming responses** — v1 uses non-streaming completions.
- **UI/rendering** — Layer 3.

## Capabilities

### New Capabilities

- `npc-actor-service`: NPC behavior through the ContentProposal pipeline — a stateless, per-NPC proposal source that assembles prompts (world voice + dossier persona + engine behavior framing + the shared engine-owned JSON contract), makes one LLM call per attempt, passes the extracted candidate through unmodified for the gate to decide, declines on transport failure/refusal/unparseable output, and reports `llm_down` to the degradation tracker when the LLM is unreachable.

### Modified Capabilities

- `content-proposal-schema`: the engine owns a canonical output-contract text describing the ContentProposal schema as a shared artifact of the schema capability — one contract, imported by every LLM-facing content service (Narrator, NPC Actor) — so services cannot drift from the schema or from each other.

## Impact

- **Code**: new `src/npc-actor/` module (types, errors, prompts, actor) mirroring `src/narrator/`; `PROPOSAL_JSON_CONTRACT` extracted to `src/proposal/contract.ts` and re-exported from `src/narrator/prompts.ts` (public surface unchanged); both modules exported from the package root. No changes to `src/llm/`, `src/turn/`, `src/gate/`, `src/degraded/`, or the journal.
- **API surface**: one new public API (`createNpcActor` + `NpcActor`/`NpcActorConfig`/`NpcActorPrompts`/`NpcActorError`); the shared contract gains a canonical home (`src/proposal/`) while remaining exported from the narrator module. Games assemble: journal + gate + loop + one actor per NPC + optional degradation tracker.
- **Dependencies**: none new.
- **Downstream risk**: purely additive; the only touched existing file behavior is the contract's import path (text identical, narrator re-export keeps every existing import working). All tests stay offline — fake clients behind `LlmClient`; the HTTP adapter is untouched.
