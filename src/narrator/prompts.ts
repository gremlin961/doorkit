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
 *
 * The contract text itself lives in the proposal module
 * (`src/proposal/contract.ts`) — the one canonical description of the
 * schema, shared by every LLM-facing content service; this module
 * re-exports it for backward compatibility.
 */
import { PROPOSAL_JSON_CONTRACT } from '../proposal/contract.js';
import type { ProposalRequest } from '../turn/index.js';

export { PROPOSAL_JSON_CONTRACT };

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
