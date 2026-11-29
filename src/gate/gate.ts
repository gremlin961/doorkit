/**
 * The Validation Gate: the engine's checkpoint before adjudication.
 *
 * Every proposal — LLM-emitted or seed-bank-frozen — passes through here.
 * The gate checks, in a fixed order: schema validity (short-circuiting —
 * a malformed proposal has no trustworthy fields), configured caps, and
 * game legality — every precondition must hold against the supplied state,
 * and every effect must be applicable to it. It then appends exactly one
 * decision event to the journal — `content.accepted` or `content.rejected`
 * with complete reasons — and returns the decision. Rejection is a normal
 * outcome, never an error.
 *
 * The gate never mutates state: preconditions are evaluated against the
 * state as given, and applying accepted effects is adjudication, which
 * belongs to the turn loop. The LLM never touches state and never decides
 * outcomes; the gate only decides and records.
 */
import {
  CONTENT_ACCEPTED,
  CONTENT_REJECTED,
  isJsonCompatible,
  isPlainObject,
} from '../journal/index.js';
import type { JsonObject, JsonValue } from '../journal/index.js';
import { validateContentProposal } from '../proposal/index.js';
import type { ContentProposal, ProposalCondition } from '../proposal/index.js';
import { GateError } from './errors.js';
import { deepEqual, display, resolvePath } from './paths.js';
import { effectIssue } from '../turn/effects.js';
import type {
  GateCaps,
  GateConfig,
  GateDecision,
  GateEvaluateOptions,
  ValidationGate,
} from './types.js';

/** Caps with every unset field resolved to absent. */
type ResolvedCaps = Partial<Record<keyof GateCaps, number>>;

const CAP_NAMES: readonly (keyof GateCaps)[] = [
  'maxNarrationLength',
  'maxTags',
  'maxPreconditions',
  'maxEffects',
];

/** Validates caps at construction: present caps must be non-negative integers. */
function validateCaps(caps?: GateCaps): ResolvedCaps {
  if (caps === undefined) {
    return {};
  }
  if (typeof caps !== 'object' || caps === null || Array.isArray(caps)) {
    throw new GateError('INVALID_CONFIG', 'caps must be an object of non-negative integers');
  }
  const resolved: ResolvedCaps = {};
  for (const name of CAP_NAMES) {
    const value = caps[name];
    if (value === undefined) {
      continue;
    }
    if (!Number.isInteger(value) || value < 0) {
      throw new GateError(
        'INVALID_CONFIG',
        `cap "${name}" must be a non-negative integer, got ${display(value)}`,
      );
    }
    resolved[name] = value;
  }
  return resolved;
}

/**
 * Evidence for a rejected proposal, honoring the journal's contract that
 * `proposal` be a plain JSON object: the value verbatim when it is a
 * JSON-compatible plain object; otherwise `{ received: <value> }` when the
 * value itself is JSON-compatible (numbers, strings, arrays, null), or
 * `{ received: <typeof> }` when it is not (functions, Dates, symbols).
 */
function evidenceFor(proposal: unknown): JsonObject {
  if (isPlainObject(proposal) && isJsonCompatible(proposal)) {
    return proposal as JsonObject;
  }
  return {
    received: isJsonCompatible(proposal) ? (proposal as JsonValue) : typeof proposal,
  };
}

/** Checks the configured caps against a valid proposal, appending reasons. */
function checkCaps(proposal: ContentProposal, caps: ResolvedCaps, reasons: string[]): void {
  if (caps.maxNarrationLength !== undefined && proposal.narration.length > caps.maxNarrationLength) {
    reasons.push(
      `narration exceeds cap: ${proposal.narration.length} chars > ${caps.maxNarrationLength}`,
    );
  }
  if (caps.maxTags !== undefined && proposal.tags.length > caps.maxTags) {
    reasons.push(`tags exceed cap: ${proposal.tags.length} > ${caps.maxTags}`);
  }
  if (
    caps.maxPreconditions !== undefined &&
    proposal.preconditions.length > caps.maxPreconditions
  ) {
    reasons.push(
      `preconditions exceed cap: ${proposal.preconditions.length} > ${caps.maxPreconditions}`,
    );
  }
  if (caps.maxEffects !== undefined && proposal.effects.length > caps.maxEffects) {
    reasons.push(`effects exceed cap: ${proposal.effects.length} > ${caps.maxEffects}`);
  }
}

/** Evaluates one precondition against state, appending a reason when it fails. */
function checkPrecondition(
  condition: ProposalCondition,
  index: number,
  state: JsonObject,
  reasons: string[],
): void {
  const where = `preconditions[${index}] failed`;
  const actual = resolvePath(state, condition.path);
  const present = actual !== undefined;

  if (condition.op === 'exists') {
    if (!present) {
      reasons.push(`${where}: path "${condition.path}" is missing from state`);
    }
    return;
  }
  if (condition.op === 'missing') {
    if (present) {
      reasons.push(`${where}: path "${condition.path}" is present in state`);
    }
    return;
  }

  if (!present) {
    reasons.push(`${where}: path "${condition.path}" is missing from state`);
    return;
  }

  if (condition.op === 'eq' || condition.op === 'ne') {
    const equal = deepEqual(actual, condition.value);
    if (condition.op === 'eq' && !equal) {
      reasons.push(
        `${where}: expected ${condition.path} eq ${display(condition.value)}, got ${display(actual)}`,
      );
    }
    if (condition.op === 'ne' && equal) {
      reasons.push(
        `${where}: expected ${condition.path} ne ${display(condition.value)}, got the same value`,
      );
    }
    return;
  }

  // Ordering ops: lt, lte, gt, gte — numbers only.
  const comparable =
    typeof actual === 'number' &&
    Number.isFinite(actual) &&
    typeof condition.value === 'number' &&
    Number.isFinite(condition.value);
  if (!comparable) {
    reasons.push(
      `${where}: ordering op "${condition.op}" requires finite numbers, got ${display(actual)} and ${display(condition.value)}`,
    );
    return;
  }
  const left = actual as number;
  const right = condition.value as number;
  const holds =
    condition.op === 'lt'
      ? left < right
      : condition.op === 'lte'
        ? left <= right
        : condition.op === 'gt'
          ? left > right
          : left >= right;
  if (!holds) {
    reasons.push(
      `${where}: expected ${condition.path} ${condition.op} ${right}, got ${left}`,
    );
  }
}

/**
 * Creates a validation gate. Caps are validated at construction; the
 * journal is the session journal every decision is recorded into.
 */
export function createValidationGate(config: GateConfig): ValidationGate {
  const caps = validateCaps(config.caps);
  const journal = config.journal;
  if (!journal || typeof journal.append !== 'function' || !Array.isArray(journal.events)) {
    throw new GateError('INVALID_CONFIG', 'journal must be a DoorKit event journal');
  }

  return {
    evaluate(
      proposal: unknown,
      state: JsonValue,
      options?: GateEvaluateOptions,
    ): GateDecision {
      if (!isPlainObject(state) || !isJsonCompatible(state)) {
        throw new GateError('INVALID_STATE', 'state must be a plain JSON object');
      }
      const request =
        options?.request === undefined ? {} : { request: options.request };

      // 1. Schema — short-circuits: a malformed proposal has no
      // trustworthy fields to cap or evaluate.
      const schema = validateContentProposal(proposal);
      if (!schema.ok) {
        const reasons = [...schema.reasons];
        journal.append(CONTENT_REJECTED, {
          proposal: evidenceFor(proposal),
          reasons,
          ...request,
        });
        return { accepted: false, reasons };
      }
      const valid = proposal as ContentProposal;

      // 2. Caps, then 3. legality — preconditions and effect applicability
      // both accumulate, so one evaluation reports every problem.
      const reasons: string[] = [];
      checkCaps(valid, caps, reasons);
      valid.preconditions.forEach((condition, index) =>
        checkPrecondition(condition, index, state, reasons),
      );
      valid.effects.forEach((effect, index) => {
        const issue = effectIssue(effect, state as JsonObject);
        if (issue !== null) {
          reasons.push(`effects[${index}] cannot apply: ${issue}`);
        }
      });

      if (reasons.length > 0) {
        journal.append(CONTENT_REJECTED, {
          proposal: evidenceFor(proposal),
          reasons,
          ...request,
        });
        return { accepted: false, reasons };
      }

      journal.append(CONTENT_ACCEPTED, { proposal: valid, ...request });
      return { accepted: true, proposal: valid, reasons: [] };
    },
  };
}
