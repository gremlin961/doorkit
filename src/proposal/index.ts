/**
 * ContentProposal schema — the single proposal shape shared by LLM output
 * and frozen seed-bank entries.
 *
 * Re-exports the public proposal API: the schema types (proposal,
 * preconditions, effects, validation result, schema version) and the pure
 * structural validator. Evaluating preconditions against game state and
 * enforcing caps belong to the validation gate; applying effects belongs
 * to the turn loop.
 */
export * from './types.js';
export * from './validate.js';
