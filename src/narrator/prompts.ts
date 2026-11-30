/**
 * Prompt assembly: the game's voice, the engine's contract.
 *
 * The engine owns a canonical JSON contract describing the ContentProposal
 * schema — the same schema the validation gate enforces — and appends it
 * to the game's system prompt, so games cannot drift from the schema and
 * the LLM speaks the exact shape seeds and gate both understand. The user
 * prompt carries the game's directive for the request, the current game
 * state as JSON (preconditions and effects are evaluated against it), and
 * — on retries — the previous rejection reasons as feedback demanding a
 * different proposal.
 */
import type { ProposalRequest } from '../turn/index.js';

/**
 * The engine-owned output contract, appended to every narrator system
 * prompt. It describes the ContentProposal schema exactly as the
 * validation gate enforces it: tags, preconditions, narration, effects.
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

/** Builds the system prompt: the game's voice plus the engine's contract. */
export function buildSystemPrompt(system: string): string {
  return `${system}\n\n${PROPOSAL_JSON_CONTRACT}`;
}

/** Builds the user prompt: directive, state JSON, and rejection feedback. */
export function buildUserPrompt(directive: string, request: ProposalRequest): string {
  const parts: string[] = [directive];
  parts.push('Current game state (JSON):');
  parts.push(JSON.stringify(request.state));
  const reasons = request.previousReasons;
  if (reasons && reasons.length > 0) {
    parts.push('Your previous proposal was rejected:');
    for (const reason of reasons) {
      parts.push(`- ${reason}`);
    }
    parts.push('Propose a DIFFERENT proposal that fixes every reason above.');
  }
  return parts.join('\n\n');
}
