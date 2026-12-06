/**
 * The NPC Actor — the second Layer 1 content service: NPC behavior
 * through the ContentProposal pipeline.
 *
 * One actor per NPC: the dossier is configuration, the request names no
 * NPC, and a game routes per-phase requests to each NPC's actor with a
 * plain source function. The actor proposes behavior, the loop's gate
 * disposes: it adapts LLM output into proposal candidates (returned
 * unmodified; the gate is the sanitizer), declines on every LLM failure
 * instead of throwing, and reports llm_down to the degradation tracker
 * when the LLM is unreachable. It owns no state, calls no gate, journals
 * nothing, and retries nothing: the turn loop remains the single
 * checkpoint.
 */
export * from './types.js';
export * from './errors.js';
export * from './prompts.js';
export * from './npc-actor.js';
