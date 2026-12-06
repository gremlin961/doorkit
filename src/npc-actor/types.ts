/**
 * NPC Actor types — the second Layer 1 content service.
 *
 * The NPC Actor adapts LLM output into behavior proposals for the turn
 * loop's validation gate. It owns no state and adjudicates nothing: one
 * invocation makes exactly one completion call, the extracted value is
 * returned unmodified (the gate is the sanitizer), and every LLM failure
 * declines the attempt instead of throwing. Retries, attempt counting,
 * gate evaluation, and journaling all belong to the turn loop — the
 * actor's candidate has no other destination.
 *
 * One actor per NPC: the dossier is configuration, the request names no
 * NPC, and a game with several NPCs routes per-phase requests to each
 * NPC's actor with a plain source function.
 */
import type { DegradationTracker } from '../degraded/index.js';
import type { LlmClient } from '../llm/index.js';
import type { ProposalRequest } from '../turn/index.js';

/**
 * The game's voice for NPC behavior: a world/scene system prompt and a
 * behavior directive builder that says what the NPC should be proposed
 * saying or doing for this request. The engine appends the dossier's
 * engine framing and its shared JSON contract to the system prompt, so
 * games never re-author the schema description.
 */
export interface NpcActorPrompts {
  /** The game's world/scene voice: setting, tone, who else is present. */
  readonly system: string;
  /** What behavior to propose for this request — the game's ask, per attempt. */
  directive(request: ProposalRequest): string;
}

/** Configuration for one NPC's actor. One instance per NPC. */
export interface NpcActorConfig {
  /** The LLM client; transport only (see the llm-client capability). */
  readonly client: LlmClient;
  /**
   * The NPC's dossier: who they are, how they speak, what they want, and
   * how far they'll go. Opaque to the engine — placed in the system
   * prompt verbatim, never interpreted. Dynamic NPC facts (mood,
   * disposition, knowledge) are game state, not dossier: they reach the
   * prompt through the request's state.
   */
  readonly dossier: string;
  /** The game's voice. */
  readonly prompts: NpcActorPrompts;
  /**
   * Optional degradation tracker; when the LLM is unreachable the actor
   * reports the canonical `llm_down` trigger through it. Refusals and
   * unparseable output are NOT degradation and never touch the tracker.
   */
  readonly degradation?: DegradationTracker;
  /** Maximum tokens per completion; the client's default applies when absent. */
  readonly maxTokens?: number;
  /** Sampling temperature; the client's default applies when absent. */
  readonly temperature?: number;
}

/** The second Layer 1 content service: NPC behavior through the proposal pipeline. */
export interface NpcActor {
  /**
   * Serve one proposal request: assemble the prompts, make exactly one
   * completion call, and resolve to the extracted candidate value — for
   * the validation gate to evaluate — or to `null`, declining the attempt.
   * Never throws; never retries; never touches state, the gate, or the
   * journal.
   */
  propose(request: ProposalRequest): Promise<unknown>;
}
