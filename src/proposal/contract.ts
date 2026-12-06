/**
 * The engine-owned output contract: the one canonical LLM-facing
 * description of the ContentProposal schema, owned by the module that
 * defines the schema itself.
 *
 * Every LLM-facing content service (Narrator, NPC Actor, Scribe) appends
 * this text to its system prompt rather than authoring its own schema
 * description, so no service can drift from the schema or from the other
 * services — one schema, one contract. The text is prompt prose, not code:
 * the validation gate remains the sanitizer, and a model that ignores the
 * contract is simply rejected with complete reasons for the retry to fix.
 */

/**
 * The canonical JSON contract describing the ContentProposal schema
 * exactly as the validation gate enforces it: tags, preconditions,
 * narration, effects.
 */
export const PROPOSAL_JSON_CONTRACT = [
  'OUTPUT CONTRACT — reply with ONE JSON object and nothing else, exactly this shape:',
  '{',
  '  "tags": ["kebab-case-tag"],',
  '  "preconditions": [{ "path": "gold", "op": "gte", "value": 50 }],',
  '  "narration": "The prose shown to the player.",',
  '  "effects": [{ "path": "gold", "op": "add", "value": -50 }]',
  '}',
  'Rules:',
  '- "tags": one or more kebab-case tags (lowercase letters, digits, hyphens).',
  '- "preconditions": conditions that must hold in the current state; use an empty array when none.',
  '  - "op" is one of eq, ne, lt, lte, gt, gte (these require "value") or exists, missing (no "value").',
  '- "narration": non-empty prose; dialogue included.',
  '- "effects": state operations applied in order; use an empty array when none.',
  '  - "op" is "set" (assign "value", creating missing paths) or "add" (add to an existing number).',
  '- "path" is a dot path of identifiers into game state, e.g. "gold" or "quest.stage".',
  '- Every field is required; no extra fields; every value must be JSON.',
].join('\n');
