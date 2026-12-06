# Tasks

## 1. Shared output contract (`src/proposal/`)

- [x] 1.1 Extract the engine-owned contract text: create `src/proposal/contract.ts` with `PROPOSAL_JSON_CONTRACT` (byte-identical text, module JSDoc stating it is the one canonical LLM-facing description of the ContentProposal schema, shared by every LLM-facing content service), export it from `src/proposal/index.ts`, and turn `src/narrator/prompts.ts` into a re-export (`export { PROPOSAL_JSON_CONTRACT } from '../proposal/contract.js'`) so every existing import — narrator tests included — keeps working unchanged. Verify: `npm run typecheck` passes and the full existing suite passes with no narrator test edits.

## 2. The NPC Actor (`src/npc-actor/`)

- [x] 2.1 Create `src/npc-actor/` types, errors, and prompt assembly: `NpcActorPrompts` (game-supplied `system` world voice + `directive(request)` behavior ask), `NpcActorConfig` (client, non-empty `dossier` string, prompts, optional degradation tracker, maxTokens, temperature), `NpcActorError` with `INVALID_CONFIG`, and `buildNpcSystemPrompt(system, dossier)` (world voice → dossier → engine-owned behavior-framing block → the shared `PROPOSAL_JSON_CONTRACT` from `src/proposal/contract.js`; named `buildNpc*` because the package root exports both services' builders and the shapes differ) plus `buildNpcUserPrompt(directive, request)` (directive + state JSON + previous rejection reasons on retries). Verify: unit tests assert the system prompt carries world voice, dossier, framing, and the shared contract, and NOT a different dossier; the user prompt carries directive + state JSON; retries carry `previousReasons`; bad config (missing client, empty dossier, missing prompts, bad options, bad tracker) fails construction with the typed error.
- [x] 2.2 Implement `createNpcActor(config)` → `propose(request)`: exactly one completion call per invocation; extracted JSON returned unmodified as the candidate; transport failure / refusal / unparseable each decline with `null` and never throw; transport failures (including a rejecting client promise) report `llm_down` with detail to the configured tracker; refusals and unparseable output never touch the tracker; no journal access, no gate calls, no state, no retries. Verify: unit tests with fake clients cover each failure kind's decline + reporting behavior, the near-miss candidate passing through unmodified, statelessness across calls, options forwarding, and two actors with different dossiers producing different system prompts for the same request.

## 3. Package exports and offline integration

- [x] 3.1 Re-export the npc-actor APIs from `src/npc-actor/index.ts` and `src/index.ts` with module JSDoc stating the contract (one actor per NPC, dossier in config, routing is the game's source function; the actor proposes behavior, the loop's gate disposes; failures decline, never error). Verify: a root-level integration test assembles journal + gate + turn loop + two actors with distinct dossiers (fake clients) + degradation tracker fully offline — each NPC's phase routes to its own actor through a plain source function, an accepted behavior proposal is applied and journaled with replay reproducing the state via `reMaterialize`, a near-miss candidate is gate-rejected and the retry prompt carries the reasons, and an LLM-down actor reports `llm_down`, skips the phase, and leaves the degraded status queryable; `npm run typecheck`, `npm test`, and `npm run lint` all pass.

## 4. Full verification

- [x] 4.1 Run `npm test` and review the suite against every scenario in `specs/npc-actor-service/spec.md` and `specs/content-proposal-schema/spec.md`; verify each scenario maps to at least one named passing test and no test touches the network or the real environment.

## Workflow follow-up

- Validate the change with `openspec validate npc-actor-service --strict` before requesting review.
- Commit conventional-style (`feat(npc-actor): ...`) once typecheck, test, and lint pass.
- Archive after approval (`openspec archive npc-actor-service --yes`), then run `openspec validate --specs --strict`.
- Tick the `npc-actor-service` line in `ROADMAP.md`, commit, and push the branch.
