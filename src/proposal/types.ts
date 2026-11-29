/**
 * ContentProposal types — the single proposal schema shared by LLM output
 * and frozen seed-bank entries.
 *
 * DoorKit's prime directive: "The LLM proposes; the engine validates and
 * bounds." The LLM emits structured proposals (narration, dialogue,
 * effects); the engine validates them against this schema, checks game
 * legality, enforces caps, and adjudicates. Seeds are the same proposals
 * authored ahead of time — one schema, one validator, no conversion layer.
 *
 * The schema is exact: unknown fields are rejected, so typos become
 * validation errors instead of silently dropped content. Everything is
 * JSON-compatible by construction so proposals can be recorded verbatim in
 * the journal and stored in seed banks without conversion.
 */
import type { JsonValue } from '../journal/index.js';

/** The version of the ContentProposal schema this module defines. */
export const CONTENT_PROPOSAL_SCHEMA_VERSION = 1;

/**
 * Precondition operators. Comparison ops test a state value against the
 * condition's `value`; existence ops test whether a state path is present
 * at all. A proposal's preconditions are implicitly ANDed.
 */
export type ProposalConditionOp =
  | 'eq'
  | 'ne'
  | 'lt'
  | 'lte'
  | 'gt'
  | 'gte'
  | 'exists'
  | 'missing';

/**
 * A machine-checkable precondition: the validation gate evaluates it
 * against game state at the proposal's `path`. Comparison ops require a
 * `value`; existence ops must not carry one.
 */
export interface ProposalCondition {
  /** Dot path of identifier segments addressing game state. */
  readonly path: string;
  /** The check to perform at the path. */
  readonly op: ProposalConditionOp;
  /** Comparison operand; required for comparison ops, forbidden otherwise. */
  readonly value?: JsonValue;
}

/** Effect operators: `set` assigns the value; `add` adds it to a number. */
export type ProposalEffectOp = 'set' | 'add';

/**
 * A mechanical effect: an ordered state operation the turn loop applies if
 * the proposal is accepted. `add` with a negative value subtracts.
 */
export interface ProposalEffect {
  /** Dot path of identifier segments addressing game state. */
  readonly path: string;
  /** The operation to perform at the path. */
  readonly op: ProposalEffectOp;
  /** The operand; must be a JSON-compatible value. */
  readonly value: JsonValue;
}

/**
 * A content proposal: what the LLM emits and what a seed bank freezes.
 * The engine validates it, checks its preconditions against game state,
 * enforces caps, and adjudicates — the proposal itself never touches state.
 */
export interface ContentProposal {
  /** Optional stable identifier; seed entries carry one, LLM output may not. */
  readonly id?: string;
  /** Kebab-case lookup keys for seed-bank matching and theming. */
  readonly tags: readonly string[];
  /** Conditions that must all hold for the proposal to be legal. */
  readonly preconditions: readonly ProposalCondition[];
  /** The prose shown to the player; dialogue included. */
  readonly narration: string;
  /** Mechanical effects applied in order if the proposal is accepted. */
  readonly effects: readonly ProposalEffect[];
}

/**
 * Result of structurally validating a value as a ContentProposal: success,
 * or every violation listed as a reason — never just the first — so
 * rejections can be journaled completely and malformed LLM output debugged
 * in one pass.
 */
export type ProposalValidation =
  | { readonly ok: true }
  | { readonly ok: false; readonly reasons: readonly string[] };
