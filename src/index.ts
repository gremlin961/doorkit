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

// Layer 0 core — randomness service (openspec/changes/randomness-service).
//
// Engine authority: this service is the engine's ONLY source of randomness
// and outcomes. The LLM never rolls dice and never decides outcomes — where
// a game's rules module delegates adjudication to engine-owned dice, the
// LLM only narrates the recorded result. Every draw is journaled as a
// resolved fact, so sessions replay from the journal alone.
export * from './randomness/index.js';

// Layer 0 core — content proposal schema (openspec/changes/content-proposal-schema).
//
// The single ContentProposal shape shared by LLM output and frozen
// seed-bank entries: tags, preconditions, narration, mechanical effects.
// The engine validates proposals against this schema and bounds them —
// the LLM never mutates state or decides outcomes. Evaluating
// preconditions and enforcing caps belong to the validation gate;
// applying effects belongs to the turn loop.
export * from './proposal/index.js';

// Layer 0 core — validation gate (openspec/changes/validation-gate).
//
// The engine's checkpoint before adjudication: schema validation, caps,
// and game-legality preconditions against current state, with every
// accept/reject decision journaled as a fact with complete reasons. The
// gate never mutates state — the LLM never mutates state or decides
// outcomes; the gate decides and records, the turn loop applies.
export * from './gate/index.js';

// Layer 0 core — turn loop (openspec/changes/turn-loop).
//
// Code owns the turn structure, never the LLM: declared phases run in
// their declared order (journaled as facts), every proposal passes the
// gate, accepted effects apply in order as journaled state deltas, and
// exhausted phases skip with journaled reasons. The loop decides nothing
// about content and mutates nothing; replay folds the journal through the
// same application semantics live play used.
export * from './turn/index.js';

// Layer 0 core — degraded mode (openspec/changes/degraded-mode).
//
// Degradation (LLM down / broke / three strikes) as first-class, journaled
// game state the player sees — never an error path. Triggers are reported
// by callers, never detected; transitions are degraded.entered /
// degraded.exited facts; the status initializes from the journal and
// replay re-materializes it through the tolerant fold.
export * from './degraded/index.js';

// Layer 1 — the LLM seam (openspec/changes/narrator-service).
//
// The shared transport boundary to any OpenAI-compatible endpoint,
// config-driven via env (LLM_BASE_URL, LLM_API_KEY, LLM_MODEL; the key
// never enters tracked files or logs). Transport only: the client never
// parses, judges, or retries — extraction and refusal detection are pure
// utilities, and every Layer 1 content service consumes the seam behind
// the injectable LlmClient interface, so tests run fully offline.
export * from './llm/index.js';

// Layer 1 — the narrator (openspec/changes/narrator-service).
//
// The first content service: narration through the ContentProposal
// pipeline. The narrator proposes, the loop's gate disposes — it adapts
// LLM output into proposal candidates (returned unmodified; the gate is
// the sanitizer), declines on every LLM failure instead of throwing, and
// reports llm_down to the degradation tracker when the LLM is
// unreachable. It owns no state, calls no gate, journals nothing, and
// retries nothing: the turn loop remains the single checkpoint.
export * from './narrator/index.js';

// Layer 1 — the NPC actor (openspec/changes/npc-actor-service).
//
// The second content service: NPC behavior through the ContentProposal
// pipeline. One actor per NPC — the dossier is configuration, the
// request names no NPC, and a game routes per-phase requests to each
// NPC's actor with a plain source function. The actor proposes behavior,
// the loop's gate disposes: candidates pass through unmodified, every
// LLM failure declines instead of throwing, and transport failures
// report llm_down to the degradation tracker. It owns no state, calls no
// gate, journals nothing, and retries nothing: the turn loop remains the
// single checkpoint.
export * from './npc-actor/index.js';
