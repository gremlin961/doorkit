/**
 * DoorKit — deterministic game engine for retro BBS door games.
 *
 * PRIME DIRECTIVE: "The LLM proposes; the engine validates and bounds."
 * The LLM emits structured ContentProposals; the engine validates them
 * against schema, game legality, and caps, then adjudicates. The LLM never
 * rolls dice, never mutates state, never decides outcomes.
 *
 * Engine code lands via OpenSpec changes (see ROADMAP.md and
 * openspec/config.yaml). Layer 0 starts here: the event journal records
 * every resolved fact as a typed event; replay is re-materialization from
 * the journal, never re-simulation.
 */
export const DOORKIT_VERSION = '0.0.1' as const;

// Layer 0 core — event journal (openspec/changes/event-journal).
export * from './journal/index.js';
