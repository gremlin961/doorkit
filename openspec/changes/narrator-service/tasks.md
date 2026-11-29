# Tasks

## 1. Turn loop: async proposal sources

- [ ] 1.1 Make the loop await its source: `runTurn` returns `Promise<TurnResult>`, each attempt awaits the source's return and treats the resolved value as the proposal (a resolved `null`/`undefined` declines; a rejected promise propagates, as a throwing sync source does today); update `ProposalSource`/`TurnLoop` JSDoc in `src/turn/types.ts`. Verify: existing turn-loop tests updated with `await` still pass unchanged for sync sources; new tests cover an async source's candidate being gate-evaluated and applied, an async decline consuming an attempt, and invalid turn requests rejecting with the typed error before anything is journaled; `npm run typecheck` passes.

## 2. The LLM seam (`src/llm/`)

- [ ] 2.1 Create `src/llm/` types and errors: `LlmClient` interface (`complete(request)` → promised text or structured failure), `LlmCompletionRequest` (system, user, optional maxTokens/temperature), `LlmCompletionResult` (`ok: true, text` | `ok: false, kind: 'http' | 'network' | 'empty', detail`), and `LlmError` with stable codes `MISSING_CONFIG` / `INVALID_CONFIG`. Verify: unit tests cover the result union's shapes and the error codes.
- [ ] 2.2 Implement the pure utilities `extractJSON(text)` (strip `<think>` blocks and code fences, direct parse, then balanced-brace scan; absence → `undefined`, never throws) and `isRefusal(text)` (first-person refusal regex; ordinary prose not flagged), ported from BarneySplat v1's proven patterns. Verify: unit tests cover plain, think-wrapped, fenced, and prose-wrapped JSON, absence, refusal phrases, and ordinary prose.
- [ ] 2.3 Implement `createEnvLlmClient(env?)` (reads `LLM_BASE_URL` / `LLM_API_KEY` / `LLM_MODEL`, trims trailing slashes, fails with `MISSING_CONFIG` naming every missing variable) and `createHttpLlmClient(config)` (validates config → `INVALID_CONFIG`; POSTs `<base>/chat/completions` with model, messages, JSON-object response format, Bearer key, timeout; maps non-2xx / connection failure / empty content to the matching failure kinds; never throws). Verify: tests use a fake env object and a stubbed global `fetch` — request path, headers, body, response-format, failure mapping, and never-throw are all asserted with zero network access.

## 3. The Narrator (`src/narrator/`)

- [ ] 3.1 Create `src/narrator/` types, errors, and prompt assembly: `NarratorPrompts` (game-supplied `system` + `directive(request)`), `NarratorConfig` (client, prompts, optional degradation tracker, maxTokens, temperature), `NarratorError` with `INVALID_CONFIG`, and the engine-owned JSON-contract block describing the ContentProposal schema. Verify: unit tests assert the system prompt carries game voice + contract, the user prompt carries directive + state JSON, retries carry `previousReasons`, and bad config fails construction with the typed error.
- [ ] 3.2 Implement `createNarrator(config)` → `propose(request)`: exactly one completion call per invocation; extracted JSON returned unmodified as the candidate; transport failure / refusal / unparseable each decline with `null` and never throw; transport failures (including a rejecting client promise) report `llm_down` with detail to the configured tracker; refusals and unparseable output never touch the tracker; no journal access, no gate calls, no state. Verify: unit tests with fake clients cover each failure kind's decline + reporting behavior, the near-miss candidate passing through unmodified, statelessness across calls, and options forwarding.

## 4. Package exports and offline integration

- [ ] 4.1 Re-export the llm and narrator APIs from `src/llm/index.ts`, `src/narrator/index.ts`, and `src/index.ts` with module JSDoc stating the contract (transport-only seam; the narrator proposes, the loop's gate disposes; failures decline, never error). Verify: a root-level integration test assembles journal + gate + turn loop + narrator (fake client) + degradation tracker fully offline — an accepted narration is applied and journaled with replay reproducing the state via `reMaterialize`, and an LLM-down client reports `llm_down`, skips the phase, and leaves the degraded status queryable; `npm run typecheck`, `npm test`, and `npm run lint` all pass.

## 5. Full verification

- [ ] 5.1 Run `npm test` and review the suite against every scenario in `specs/llm-client/spec.md`, `specs/narrator-service/spec.md`, and `specs/turn-loop/spec.md`; verify each scenario maps to at least one named passing test and no test touches the network or the real environment.

## Workflow follow-up

- Validate the change with `openspec validate narrator-service --strict` before requesting review.
- Commit conventional-style (`feat(narrator): ...`) once typecheck, test, and lint pass.
- Archive after approval (`openspec archive narrator-service --yes`), then run `openspec validate --specs --strict`.
- Tick the `narrator-service` line in `ROADMAP.md`, commit, and push the branch.
