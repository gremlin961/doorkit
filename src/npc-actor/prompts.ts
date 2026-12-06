/**
 * Prompt assembly for NPC behavior: the game's world voice, the NPC's
 * dossier persona, the engine's behavior framing, and the engine's shared
 * JSON contract.
 *
 * The system prompt is built in a fixed order — world voice, dossier,
 * behavior framing, contract — so the engine's blocks always follow the
 * game's persona and cannot be softened by it. The user prompt carries
 * the game's behavior directive for the request, the current game state
 * as JSON (preconditions and effects are evaluated against it), and — on
 * retries — the previous rejection reasons as feedback demanding a
 * different proposal.
 *
 * The output shape is deliberately NOT special: an NPC behavior proposal
 * is a plain ContentProposal — dialogue in `narration`, attempted state
 * changes in `effects` — validated by the same gate under the same schema
 * and caps as any narration. What differs from narration is who speaks
 * (the dossier's persona, not a narrator) and what is proposed (behavior,
 * framed by the engine as attempts the engine disposes of).
 */
import { PROPOSAL_JSON_CONTRACT } from '../proposal/contract.js';
import type { ProposalRequest } from '../turn/index.js';

/**
 * The engine-owned behavior framing, appended after the dossier and
 * before the contract: the model speaks and acts as the dossier's NPC,
 * proposes what that NPC says and attempts, and never declares outcomes —
 * the engine validates and bounds every effect. Engine-owned so games
 * cannot soften it.
 */
export const BEHAVIOR_FRAMING = [
  'BEHAVIOR FRAMING — you speak and act as ONE NPC: the one described in the dossier above.',
  '- "narration" is that NPC\'s own voice: what they say and do, in character.',
  '- "effects" are what that behavior ATTEMPTS to change in the game state.',
  '- The engine validates and bounds every effect before anything is applied — propose attempts, never declare outcomes.',
].join('\n');

/**
 * Builds the system prompt: the game's world voice, the NPC's dossier
 * persona, the engine's behavior framing, and the engine's shared contract.
 *
 * Named distinctly from the narrator's builders — the shapes differ (the
 * dossier is an argument) and the package root exports both services.
 */
export function buildNpcSystemPrompt(system: string, dossier: string): string {
  return `${system}\n\n${dossier}\n\n${BEHAVIOR_FRAMING}\n\n${PROPOSAL_JSON_CONTRACT}`;
}

/** Builds the user prompt: behavior directive, state JSON, and rejection feedback. */
export function buildNpcUserPrompt(directive: string, request: ProposalRequest): string {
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
