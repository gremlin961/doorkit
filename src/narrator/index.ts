/**
 * The Narrator — the first Layer 1 content service: narration through the
 * ContentProposal pipeline.
 *
 * The narrator proposes, the loop's gate disposes: the narrator adapts
 * LLM output into proposal candidates and declines on every LLM failure;
 * the turn loop owns retries, attempt counting, gate evaluation, and
 * journaling. Failures are declines, never errors.
 */
export * from './types.js';
export * from './errors.js';
export * from './prompts.js';
export * from './narrator.js';
