# Design

## Context

Phase 1 established the pipeline: the turn loop runs declared phases, asks a `ProposalSource` for a candidate per attempt, sends it through the validation gate (which journals every decision), and applies accepted effects as journaled deltas. The loop's source seam is currently synchronous, and Layer 0 is fully offline. The Narrator is the first Layer 1 service: it must adapt LLM output into proposal candidates without gaining any engine authority — no state, no adjudication, no journal writes. BarneySplat v1 (`server/llm.ts`, `server/game.ts`) supplies the proven patterns this change adopts: robust JSON extraction (think-block/fence stripping, balanced-brace scan), refusal detection, and env-driven client config.

## Goals / Non-Goals

- Goals: the LLM seam as an injectable interface with one OpenAI-compatible adapter; the Narrator as a stateless adapter from LLM output to proposal candidates; failures as declines, never errors; degradation reported where the judgment lives (Layer 1); the turn loop able to host async sources; everything testable offline with fakes.
- Non-Goals: budget accounting, seed-bank fallback, streaming, prompt-kit authoring formats, narrator-owned retries, any narrator journal events (see proposal out-of-scope).

## Decisions

### D1. The Narrator is a proposal source; the loop stays the single checkpoint

The Narrator's `propose(request)` returns a candidate value or `null` — exactly the `ProposalSource` contract, made async. It does **not** call the gate, journal, retry, or remember anything between calls. Rationale: the loop already owns retries, attempt counting, `previousReasons` feedback, gate evaluation, and journaling; a narrator that also called the gate would create a second checkpoint and double-journaled decisions, and would duplicate the retry machinery the loop exists to own. "Adapts LLM output and pushes it through the gate" is satisfied architecturally: the candidate's only destination is the gate, via the loop. The integration test proves the full path: narrator → gate → applied delta, all journaled.

### D2. The turn loop learns to await sources (the one breaking change)

`ProposalSource`'s TypeScript type (`(request) => unknown`) already admits promises — today an async source would be useless because the loop would evaluate the promise *object* through the gate and reject it as a schema violation. The fix is behavioral: `runTurn` becomes async, awaits each source result, and treats the resolved value as the attempt's proposal. Synchronous sources behave identically (`await` on a non-promise is the value). Source rejections propagate, exactly as a throwing sync source does today — fail-fast, unchanged. Replay is untouched: the journal records decisions and deltas, not source mechanics. This is deliberately done in the first Phase 2 change because every later content service (NPC Actor, Scribe) needs the same seam; deferring it would force the Narrator into a sync shape it cannot have.

### D3. The LLM seam is transport-only; extraction and refusal detection are pure functions

`LlmClient.complete` returns `{ ok: true, text }` or `{ ok: false, kind: 'http' | 'network' | 'empty', detail }` — it never parses JSON and never judges refusals, so fakes are trivial and the client stays replaceable (a game can implement the interface itself to reach exotic endpoints or add model-specific body fields like `reasoning_effort`; no config surface needed). `extractJSON(text)` and `isRefusal(text)` are exported pure functions — the BarneySplat patterns (strip `<think>` blocks and code fences, direct parse, balanced-brace scan; the refusal regex is consulted only when no JSON came back) — shared by the Narrator now and the NPC Actor/Scribe later.

### D4. The gate is the sanitizer

BarneySplat v1 needed `sanitizeScene`/`sanitizeOutcome` because it had no validation gate. DoorKit does: the Narrator passes the extracted value through **unmodified** — no normalization, no field fixing, no pre-validation. A near-miss (say, missing `narration`) is rejected by the gate with complete schema reasons, the loop feeds those reasons back as `previousReasons`, and the LLM self-corrects on the retry. Any narrator-side "help" would be the LLM judging content — exactly what the prime directive forbids.

### D5. Failure taxonomy: every LLM failure declines the attempt; transport failure reports `llm_down`

One `propose` call = one completion attempt. Three failure kinds, all returning `null` (decline), never throwing:

- **Transport failure** (`http` / `network` / `empty`): the LLM is down — the narrator reports `llm_down` through the optional `DegradationTracker` in its config (degraded-mode D1 puts this judgment in Layer 1) and declines. The tracker journals the fact; the narrator writes nothing itself.
- **Refusal** (censored): the model is up but won't comply — not degradation. Decline; the loop's retry/skip machinery handles it. No in-narrator nudge-retry: retries belong to the loop.
- **Unparseable output**: decline; the loop retries with its generic decline reason.

Decline *reasons* beyond `llm_down` are not journaled in this change — the loop's decline/skip events already record that attempts were consumed, and richer retry accounting belongs to the budget-governor change.

### D6. Prompt assembly: game voice, engine contract

The game supplies `prompts.system` (role, tone, world) and `prompts.directive(request)` (what to narrate now); the engine owns a canonical JSON-contract block describing the ContentProposal schema (tags/preconditions/narration/effects, kebab-case tags, dot paths, ops), appended to the system prompt so games cannot drift from the schema. The user prompt is the directive plus the current state as JSON plus — when `previousReasons` are present — the previous rejection reasons as explicit feedback. The prompt kit *authoring format* stays out of scope (Layer 2's game-manifest change); these two fields are the minimal interface the Narrator needs.

### D7. Env-driven client, typed boundary errors

`createEnvLlmClient(env?)` reads `LLM_BASE_URL`, `LLM_API_KEY`, `LLM_MODEL` (trailing slashes trimmed, BarneySplat `env.ts` pattern) and fails construction with `LlmError('MISSING_CONFIG')` naming every missing variable — fail-fast at startup, never mid-session. `createHttpLlmClient(config)` validates config (`INVALID_CONFIG`) and uses `fetch` with `AbortSignal.timeout`. Only construction throws; `complete` reports failures as results. Tests never read the real environment and never touch the network: fakes implement `LlmClient`, and the HTTP adapter is tested against a stubbed global `fetch` (request shape, headers, body, error mapping) — offline.

## Risks / Trade-offs

- **Async `runTurn` is a breaking API change** to a Phase 1 capability. Accepted: pre-1.0, no consumers yet, and every Phase 2 service needs it. The spec delta pins the new contract; sync sources are unaffected.
- **A declined attempt loses its *why*** (censored vs unparseable) in the journal. Accepted for v1: the loop already records attempts and skips, `llm_down` reaches the journal through the tracker, and retry accounting is the budget governor's job.
- **The JSON contract block is prose, not code** — a model can still ignore it. Accepted: the gate rejects with complete reasons and the retry feedback loop recovers; this is the architecture working as designed, not a gap.

## Migration

Purely additive except the `runTurn` signature: existing callers add `await`. No journal format changes; replay of existing journals is unaffected.

## Open Questions

- None.
