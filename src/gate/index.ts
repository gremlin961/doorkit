/**
 * Validation Gate — the engine's checkpoint before adjudication.
 *
 * Re-exports the public gate API: types (config, caps, decisions), the
 * typed error model, path resolution and comparison semantics, and the
 * gate factory. Every decision is journaled; applying accepted effects is
 * adjudication, which belongs to the turn loop.
 */
export * from './types.js';
export * from './errors.js';
export * from './paths.js';
export * from './gate.js';
