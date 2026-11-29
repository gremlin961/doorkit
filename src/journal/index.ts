/**
 * Event journal — DoorKit's append-only record of resolved facts.
 *
 * Re-exports the public journal API: types, errors, the event type registry,
 * the journal itself (append / fold / reMaterialize), JSON serialization,
 * and JSON-file persistence.
 */
export * from './types.js';
export * from './errors.js';
export * from './registry.js';
export * from './journal.js';
export * from './serialize.js';
export * from './file.js';
