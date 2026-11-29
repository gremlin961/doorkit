/**
 * Structural validation for ContentProposals — the same rules for LLM
 * output and frozen seed-bank entries.
 *
 * A pure, total function: it never throws, never mutates its input, and
 * returns every violation as a reason rather than stopping at the first,
 * so rejections can be journaled completely (`content.rejected` carries
 * `reasons: string[]`) and malformed LLM output debugged in one pass.
 * Reasons are produced in a fixed field order, so repeated validation of
 * the same value yields identical reasons.
 *
 * What this validates is the SHAPE: fields, types, enums, path grammar,
 * and JSON compatibility. Whether a proposal is legal right now
 * (preconditions against game state) and whether it fits configured caps
 * are the validation gate's concerns.
 */
import { isJsonCompatible, isPlainObject } from '../journal/index.js';
import type { ProposalValidation } from './types.js';

/** All precondition ops, in enum order. */
const CONDITION_OPS: readonly string[] = [
  'eq',
  'ne',
  'lt',
  'lte',
  'gt',
  'gte',
  'exists',
  'missing',
];

/** Precondition ops that compare against a `value`. */
const COMPARISON_OPS: readonly string[] = ['eq', 'ne', 'lt', 'lte', 'gt', 'gte'];

/** All effect ops, in enum order. */
const EFFECT_OPS: readonly string[] = ['set', 'add'];

/** The exact set of top-level proposal fields. */
const PROPOSAL_FIELDS: readonly string[] = [
  'id',
  'tags',
  'preconditions',
  'narration',
  'effects',
];

/** One dot-path segment: letters, digits, underscores; not starting with a digit. */
const PATH_SEGMENT = /^[A-Za-z_][A-Za-z0-9_]*$/;

/** A tag: lowercase letters and digits joined by single hyphens. */
const TAG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0;
}

/** Validates a dot path, appending a reason naming `where` on failure. */
function validatePath(path: unknown, where: string, reasons: string[]): void {
  if (!isNonEmptyString(path)) {
    reasons.push(`${where}: "path" must be a non-empty string`);
    return;
  }
  const segments = path.split('.');
  if (!segments.every((segment) => PATH_SEGMENT.test(segment))) {
    reasons.push(
      `${where}: "path" must be dot-separated identifier segments (letters, digits, underscores; not starting with a digit), got ${JSON.stringify(path)}`,
    );
  }
}

/** Rejects fields outside `allowed`, naming `where`. */
function rejectUnknownFields(
  value: Record<string, unknown>,
  allowed: readonly string[],
  where: string,
  reasons: string[],
): void {
  for (const key of Object.keys(value)) {
    if (!allowed.includes(key)) {
      reasons.push(`${where}: unknown field "${key}"`);
    }
  }
}

/** Validates one precondition object. */
function validateCondition(condition: unknown, index: number, reasons: string[]): void {
  const where = `"preconditions"[${index}]`;
  if (!isPlainObject(condition)) {
    reasons.push(`${where} must be an object`);
    return;
  }
  rejectUnknownFields(condition, ['path', 'op', 'value'], where, reasons);
  validatePath(condition.path, where, reasons);
  const op = condition.op;
  if (typeof op !== 'string' || !CONDITION_OPS.includes(op)) {
    reasons.push(`${where}: "op" must be one of ${CONDITION_OPS.join(', ')}`);
    return;
  }
  if (COMPARISON_OPS.includes(op)) {
    if (!('value' in condition)) {
      reasons.push(`${where}: comparison op "${op}" requires a "value"`);
    } else if (!isJsonCompatible(condition.value)) {
      reasons.push(`${where}: "value" must be a JSON-compatible value`);
    }
  } else if ('value' in condition) {
    reasons.push(`${where}: existence op "${op}" must not carry a "value"`);
  }
}

/** Validates one effect object. */
function validateEffect(effect: unknown, index: number, reasons: string[]): void {
  const where = `"effects"[${index}]`;
  if (!isPlainObject(effect)) {
    reasons.push(`${where} must be an object`);
    return;
  }
  rejectUnknownFields(effect, ['path', 'op', 'value'], where, reasons);
  validatePath(effect.path, where, reasons);
  const op = effect.op;
  if (typeof op !== 'string' || !EFFECT_OPS.includes(op)) {
    reasons.push(`${where}: "op" must be one of ${EFFECT_OPS.join(', ')}`);
    return;
  }
  if (!('value' in effect)) {
    reasons.push(`${where}: op "${op}" requires a "value"`);
  } else if (!isJsonCompatible(effect.value)) {
    reasons.push(`${where}: "value" must be a JSON-compatible value`);
  }
}

/**
 * Validates a value as a ContentProposal. Returns success, or failure with
 * every violation listed as a reason. Pure and total: no throwing, no
 * mutation, deterministic reasons in a fixed field order.
 */
export function validateContentProposal(value: unknown): ProposalValidation {
  if (!isPlainObject(value)) {
    return { ok: false, reasons: ['proposal must be a JSON object'] };
  }
  const reasons: string[] = [];

  rejectUnknownFields(value, PROPOSAL_FIELDS, 'proposal', reasons);

  if (value.id !== undefined && !isNonEmptyString(value.id)) {
    reasons.push('"id" must be a non-empty string');
  }

  if (value.tags === undefined) {
    reasons.push('missing required field "tags"');
  } else if (!Array.isArray(value.tags) || value.tags.length === 0) {
    reasons.push('"tags" must be a non-empty array of strings');
  } else {
    value.tags.forEach((tag, index) => {
      if (typeof tag !== 'string' || !TAG.test(tag)) {
        // Stringify only strings — stringify on arbitrary values (cycles,
        // symbols) could throw, and this validator must never throw.
        const shown = typeof tag === 'string' ? JSON.stringify(tag) : typeof tag;
        reasons.push(
          `"tags"[${index}] must be a kebab-case string (lowercase letters, digits, hyphens), got ${shown}`,
        );
      }
    });
  }

  if (value.preconditions === undefined) {
    reasons.push('missing required field "preconditions"');
  } else if (!Array.isArray(value.preconditions)) {
    reasons.push('"preconditions" must be an array of condition objects');
  } else {
    value.preconditions.forEach((condition, index) =>
      validateCondition(condition, index, reasons),
    );
  }

  if (value.narration === undefined) {
    reasons.push('missing required field "narration"');
  } else if (!isNonEmptyString(value.narration)) {
    reasons.push('"narration" must be a non-empty string');
  }

  if (value.effects === undefined) {
    reasons.push('missing required field "effects"');
  } else if (!Array.isArray(value.effects)) {
    reasons.push('"effects" must be an array of effect objects');
  } else {
    value.effects.forEach((effect, index) => validateEffect(effect, index, reasons));
  }

  return reasons.length === 0 ? { ok: true } : { ok: false, reasons };
}
