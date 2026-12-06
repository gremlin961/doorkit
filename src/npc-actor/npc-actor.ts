/**
 * The NPC Actor: the second Layer 1 content service — NPC behavior
 * through the ContentProposal pipeline.
 *
 * `propose(request)` serves one turn-loop attempt: assemble the prompts
 * (world voice + dossier persona + engine-owned behavior framing + shared
 * JSON contract; behavior directive + state + rejection feedback), make
 * exactly ONE completion call, extract the JSON object, and resolve to it
 * UNMODIFIED — the validation gate is the sanitizer; the actor never
 * normalizes, repairs, or pre-validates. Every LLM failure declines the
 * attempt with `null` instead of throwing:
 *
 * - transport failure (`http` / `network` / `empty`, or a rejecting
 *   client promise): the LLM is down — report the canonical `llm_down`
 *   trigger, with detail, through the configured degradation tracker
 *   (Layer 1 judgment, per degraded mode's "reported, never detected").
 * - refusal (censored) or unparseable output: the model is up — NOT
 *   degradation; the tracker is never told. Both decline the attempt;
 *   the distinction is unobservable at this boundary (neither retries
 *   in-process, neither nudges), so one decline covers both. Refusals
 *   are never retried in-process — retries belong to the turn loop.
 *
 * The actor owns no state and adjudicates nothing: no memory between
 * invocations, no journal access, no gate calls, no retries — retries,
 * attempt counting, gate evaluation, and journaling belong to the turn
 * loop, which is the candidate's only destination. One actor per NPC:
 * the dossier is configuration, and a game routes per-phase requests to
 * each NPC's actor with a plain source function.
 */
import { extractJSON } from '../llm/index.js';
import type { LlmCompletionRequest } from '../llm/index.js';
import { NpcActorError } from './errors.js';
import { buildNpcSystemPrompt, buildNpcUserPrompt } from './prompts.js';
import type { NpcActor, NpcActorConfig } from './types.js';

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0;
}

/** Validates actor configuration at construction. */
function validateConfig(config: NpcActorConfig): void {
  if (typeof config !== 'object' || config === null) {
    throw new NpcActorError('INVALID_CONFIG', 'config must be an object');
  }
  const client = config.client as { complete?: unknown } | undefined;
  if (!client || typeof client.complete !== 'function') {
    throw new NpcActorError('INVALID_CONFIG', 'client must be a DoorKit LLM client');
  }
  if (!isNonEmptyString(config.dossier)) {
    throw new NpcActorError('INVALID_CONFIG', 'dossier must be a non-empty string');
  }
  const prompts = config.prompts;
  if (!prompts || typeof prompts !== 'object') {
    throw new NpcActorError('INVALID_CONFIG', 'prompts must be a NpcActorPrompts object');
  }
  if (!isNonEmptyString(prompts.system)) {
    throw new NpcActorError('INVALID_CONFIG', 'prompts.system must be a non-empty string');
  }
  if (typeof prompts.directive !== 'function') {
    throw new NpcActorError('INVALID_CONFIG', 'prompts.directive must be a function');
  }
  if (config.maxTokens !== undefined && (!Number.isInteger(config.maxTokens) || config.maxTokens <= 0)) {
    throw new NpcActorError(
      'INVALID_CONFIG',
      `maxTokens must be a positive integer, got ${String(config.maxTokens)}`,
    );
  }
  if (
    config.temperature !== undefined &&
    (!Number.isFinite(config.temperature) || config.temperature < 0)
  ) {
    throw new NpcActorError(
      'INVALID_CONFIG',
      `temperature must be a finite non-negative number, got ${String(config.temperature)}`,
    );
  }
  const degradation = config.degradation as { report?: unknown } | undefined;
  if (degradation !== undefined && (!degradation || typeof degradation.report !== 'function')) {
    throw new NpcActorError('INVALID_CONFIG', 'degradation must be a DoorKit degradation tracker');
  }
}

/**
 * Creates one NPC's actor. Configuration is validated at construction;
 * `propose` never throws, whatever the client resolves or rejects.
 */
export function createNpcActor(config: NpcActorConfig): NpcActor {
  validateConfig(config);
  const { client, dossier, prompts, degradation, maxTokens, temperature } = config;
  const systemPrompt = buildNpcSystemPrompt(prompts.system, dossier);

  return {
    async propose(request) {
      const completion: LlmCompletionRequest = {
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: buildNpcUserPrompt(prompts.directive(request), request) },
        ],
        ...(maxTokens !== undefined ? { maxTokens } : {}),
        ...(temperature !== undefined ? { temperature } : {}),
      };

      let result;
      try {
        result = await client.complete(completion);
      } catch (error) {
        // A rejecting client promise is a transport failure by contract.
        const detail = error instanceof Error ? error.message : String(error);
        degradation?.report('llm_down', `LLM client rejected: ${detail}`);
        return null;
      }

      if (!result.ok) {
        // The LLM is unreachable — degradation, reported where the
        // judgment lives (Layer 1); the tracker journals the fact.
        degradation?.report('llm_down', result.detail);
        return null;
      }

      const candidate = extractJSON(result.text);
      if (candidate === undefined) {
        // No JSON object: a refusal (censored) or unparseable output —
        // the model is up, so this is never degradation. Both decline;
        // the loop's retry/skip machinery handles what happens next.
        return null;
      }
      // The gate is the sanitizer: pass the candidate through unmodified.
      return candidate;
    },
  };
}
