# Proposal

## Why

Phase 1 built the deterministic engine — journal, randomness, proposal schema, validation gate, turn loop, degraded mode — but nothing speaks to an LLM yet. Phase 2 starts here: narration must flow through the ContentProposal pipeline (source → gate → apply), with the LLM strictly on the proposing side of the prime directive. This change is also where the LLM seam first appears, so it must establish the shared, config-driven, fully offline-testable client that the NPC Actor and Scribe services will reuse in their own changes.

## What Changes

- **New `llm-client` capability** — the shared LLM seam behind an interface:
  - `LlmClient` — an injectable interface (`complete(request)` → promised text or a structured transport failure); transport only: it never parses, judges, or retries.
  - `createEnvLlmClient()` / `createHttpLlmClient(config)` — an OpenAI-compatible `/chat/completions` adapter (Bearer auth, JSON response format, timeout) whose base URL, API key, and model come from `LLM_BASE_URL`, `LLM_API_KEY`, `LLM_MODEL`; a missing variable fails construction with a typed error. The key never enters tracked files or logs.
  - Pure extraction utilities proven in BarneySplat v1, exported for all Layer 1 services: `extractJSON` (strips `<think>` blocks and code fences, direct parse, balanced-brace scan) and `isRefusal` (censored-refusal detection).
- **New `narrator-service` capability** — the Narrator, the first Layer 1 content service:
  - `createNarrator({ client, prompts, degradation? })` → `propose(request)` — an async proposal source for the turn loop: one LLM call per attempt, the extracted value returned unmodified as the candidate (or `null` to decline the attempt).
  - Prompt assembly: game-supplied voice (`system`, `directive(request)`) plus an engine-owned JSON contract describing the ContentProposal schema, the current state as JSON, and the previous rejection reasons fed back on retries.
  - Failure taxonomy — transport failure, refusal (censored), unparseable output — always declines, never throws; a transport failure additionally reports `llm_down` to the configured degradation tracker (Layer 1 judgment, per degraded mode's "reported, never detected").
  - The narrator owns no state, calls no gate, journals nothing, retries nothing — the turn loop remains the single checkpoint that validates, journals, and applies.
- **Modified `turn-loop` capability** — **BREAKING**: `runTurn` becomes async and awaits its proposal source, so Layer 1 services (which are inherently async) can fill the source seam; synchronous sources behave exactly as before. The journal format, phase structure, retry semantics, and replay guarantees are unchanged.

Sized for one session: two small new modules (`src/llm/`, `src/narrator/`), one small behavioral change to the turn loop (await the source), root exports, and fully offline tests. No new dependencies.

Out of scope (explicit):

- **Budget governor and token accounting** — the later Phase 2 change; retries it counts are the loop's, already journaled as attempts.
- **Seed banks and fallback content selection** — later Phase 2; the Narrator declines on failure and the loop skips, per degraded mode.
- **Streaming responses and incremental extraction** — v1 uses non-streaming completions; BarneySplat's `streamChat`/string-stream patterns are a future optimization.
- **NPC Actor and Scribe services** — separate changes; they reuse `llm-client`.
- **Prompt-kit authoring format** — Layer 2 (`game-manifest`); v1 takes a system prompt and a directive function inline.
- **Narrator journal events** (e.g., decline reasons beyond `llm_down`) — the loop's attempt/skip events already record that attempts were consumed; richer retry accounting belongs to the budget governor.
- **UI/rendering** — Layer 3.

## Capabilities

### New Capabilities

- `llm-client`: The shared LLM seam — an injectable transport-only client interface, an OpenAI-compatible adapter configured from `LLM_BASE_URL`/`LLM_API_KEY`/`LLM_MODEL` with typed construction errors, and pure JSON-extraction and refusal-detection utilities shared by every Layer 1 content service.
- `narrator-service`: Narration through the ContentProposal pipeline — a stateless, async proposal source that assembles prompts (game voice + engine-owned JSON contract + state + rejection feedback), makes one LLM call per attempt, passes the extracted candidate through unmodified for the gate to decide, declines on transport failure/refusal/unparseable output, and reports `llm_down` to the degradation tracker when the LLM is unreachable.

### Modified Capabilities

- `turn-loop`: The proposal source may return its proposal as a promise — the loop awaits it and evaluates the resolved value; `runTurn` becomes async (returns `Promise<TurnResult>`), with synchronous sources unchanged and all journaling, retry, and replay behavior identical.

## Impact

- **Code**: new `src/llm/` (types, errors, client, extraction) and `src/narrator/` (types, errors, prompts, narrator) modules exported from the package root; `src/turn/loop.ts` and `src/turn/types.ts` gain the async source handling (`runTurn` → `Promise<TurnResult>`); existing turn-loop tests updated with `await`. No journal, gate, proposal, randomness, or degraded-mode changes.
- **API surface**: two new public APIs (`LlmClient` + factories + extraction utilities; `Narrator` + config) and one breaking change (`runTurn` async). Games assemble: journal + gate + loop + narrator (fake or env client) + optional degradation tracker.
- **Dependencies**: none new (global `fetch`, Node 24).
- **Downstream risk**: the async `runTurn` change is the only breaking surface and is pinned by the turn-loop spec delta; everything else is additive. All tests stay offline — fakes behind `LlmClient`, stubbed `fetch` for the HTTP adapter.
