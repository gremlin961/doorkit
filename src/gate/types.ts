/**
 * Validation Gate types — the engine's checkpoint before adjudication.
 *
 * "The LLM proposes; the engine validates and bounds." The gate checks a
 * proposal against the schema, configured caps, and game legality
 * (preconditions against current state), records the decision as a journal
 * fact, and returns it. The gate never mutates state: applying accepted
 * effects is adjudication, which belongs to the turn loop.
 */
import type { ContentProposal, Journal, JsonValue } from '../index.js';

/** Structural caps bounding proposals. Unset caps constrain nothing. */
export interface GateCaps {
  /** Maximum narration length in characters. */
  readonly maxNarrationLength?: number;
  /** Maximum number of tags. */
  readonly maxTags?: number;
  /** Maximum number of preconditions. */
  readonly maxPreconditions?: number;
  /** Maximum number of effects. */
  readonly maxEffects?: number;
}

/** Configuration for a validation gate. */
export interface GateConfig {
  /** The session journal; every decision is recorded here. */
  readonly journal: Journal;
  /** Structural caps; omitted or unset fields mean unconstrained. */
  readonly caps?: GateCaps;
}

/** Options for a single evaluation. */
export interface GateEvaluateOptions {
  /** Optional caller label recorded with the decision for auditability. */
  readonly request?: string;
}

/**
 * The outcome of evaluating a proposal: accepted with the validated
 * proposal, or rejected with non-empty reasons. Rejection is a normal
 * outcome, never an error.
 */
export interface GateDecision {
  readonly accepted: boolean;
  /** The validated proposal; present when accepted. */
  readonly proposal?: ContentProposal;
  /** Rejection reasons; empty when accepted. */
  readonly reasons: readonly string[];
}

/** The engine's checkpoint before adjudication. */
export interface ValidationGate {
  /**
   * Evaluate a proposal against the current game state, append exactly one
   * decision event to the journal, and return the decision. Reads state
   * only — never mutates it — and never throws on any proposal value.
   */
  evaluate(
    proposal: unknown,
    state: JsonValue,
    options?: GateEvaluateOptions,
  ): GateDecision;
}
