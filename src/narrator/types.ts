/**
 * Narrator types — the first Layer 1 content service.
 *
 * The Narrator adapts LLM output into proposal candidates for the turn
 * loop's validation gate. It owns no state and adjudicates nothing: one
 * invocation makes exactly one completion call, the extracted value is
 * returned unmodified (the gate is the sanitizer), and every LLM failure
 * declines the attempt instead of throwing. Retries, attempt counting,
 * gate evaluation, and journaling all belong to the turn loop — the
 * narrator's candidate has no other destination.
 */
import type { DegradationTracker } from '../degraded/index.js';
import type { LlmClient } from '../llm/index.js';
import type { ProposalRequest } from '../turn/index.js';

/**
 * The game's voice: a system prompt (role, tone, world) and a directive
 * builder that says what to narrate for this request. The engine appends
 * its own JSON contract to the system prompt, so games never re-author
 * the schema description.
 */
export interface NarratorPrompts {
  /** The game's system prompt: role, tone, world rules. */
  readonly system: string;
  /** What to narrate for this request — the game's ask, per attempt. */
  directive(request: ProposalRequest): string;
}

/** Configuration for a narrator. */
export interface NarratorConfig {
  /** The LLM client; transport only (see the llm-client capability). */
  readonly client: LlmClient;
  /** The game's voice. */
  readonly prompts: NarratorPrompts;
  /**
   * Optional degradation tracker; when the LLM is unreachable the narrator
   * reports the canonical `llm_down` trigger through it. Refusals and
   * unparseable output are NOT degradation and never touch the tracker.
   */
  readonly degradation?: DegradationTracker;
  /** Maximum tokens per completion; the client's default applies when absent. */
  readonly maxTokens?: number;
  /** Sampling temperature; the client's default applies when absent. */
  readonly temperature?: number;
}

/** The first Layer 1 content service: narration through the proposal pipeline. */
export interface Narrator {
  /**
   * Serve one proposal request: assemble the prompts, make exactly one
   * completion call, and resolve to the extracted candidate value — for
   * the validation gate to evaluate — or to `null`, declining the attempt.
   * Never throws; never retries; never touches state, the gate, or the
   * journal.
   */
  propose(request: ProposalRequest): Promise<unknown>;
}
