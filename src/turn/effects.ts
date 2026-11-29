/**
 * Effect application semantics — shared by live play (the turn loop) and
 * replay (games' reducers), so re-materialization equals live results by
 * construction.
 *
 * Semantics:
 * - `set` assigns the value at the path, creating plain-object
 *   intermediates as needed; it requires every existing intermediate to be
 *   a plain object (it never clobbers other values).
 * - `add` adds to an existing finite number at the path; it never creates
 *   paths and never coerces. There is no implicit zero-defaulting —
 *   explicitness beats convenience for journaled facts.
 *
 * `effectIssue` is the gate's applicability check; `applyEffects` is the
 * applier. They agree by construction: an effect with no issue mutates
 * state exactly as expected, and an effect with an issue is a no-op (which
 * in live play cannot happen — the gate rejects it first; the tolerance
 * exists only for foreign deltas folded through reducers).
 */
import { isPlainObject } from '../journal/index.js';
import type { JsonObject, JsonValue } from '../journal/index.js';
import type { ProposalEffect } from '../proposal/index.js';

/** A mutable JSON object — the applier works on a clone of game state. */
interface MutableJsonObject {
  [key: string]: JsonValue;
}

/**
 * Returns the reason an effect cannot be applied to the state, or `null`
 * when it is applicable. The reason names the path and the problem; the
 * caller prefixes it with the effect's position.
 */
export function effectIssue(effect: ProposalEffect, state: JsonObject): string | null {
  if (effect.op === 'add' && (typeof effect.value !== 'number' || !Number.isFinite(effect.value))) {
    return 'value must be a finite number for "add"';
  }
  const segments = effect.path.split('.');
  let cursor: JsonValue = state;
  for (let i = 0; i < segments.length - 1; i++) {
    if (!isPlainObject(cursor)) {
      return `path "${segments.slice(0, i + 1).join('.')}" is not an object`;
    }
    const next: JsonValue | undefined = cursor[segments[i]!];
    if (next === undefined) {
      if (effect.op === 'add') {
        // `add` never creates paths: the leaf can never exist.
        return `path "${effect.path}" is missing from state`;
      }
      // `set` creates the rest of the path.
      return null;
    }
    cursor = next;
  }
  if (!isPlainObject(cursor)) {
    return `path "${segments.slice(0, -1).join('.')}" is not an object`;
  }
  if (effect.op === 'add') {
    const current = cursor[segments[segments.length - 1]!];
    if (current === undefined) {
      return `path "${effect.path}" is missing from state`;
    }
    if (typeof current !== 'number' || !Number.isFinite(current)) {
      return `path "${effect.path}" is not a number`;
    }
  }
  return null;
}

/**
 * Applies effects in order to a CLONE of the state and returns the new
 * state; the input is never mutated. Effects with applicability issues are
 * skipped (they cannot occur in live play — the gate rejects them first;
 * this tolerance is for foreign deltas folded through reducers).
 */
export function applyEffects(state: JsonObject, effects: readonly ProposalEffect[]): JsonObject {
  const next = structuredClone(state) as MutableJsonObject;
  for (const effect of effects) {
    applyOne(next, effect);
  }
  return next;
}

function applyOne(state: MutableJsonObject, effect: ProposalEffect): void {
  const segments = effect.path.split('.');
  let cursor: MutableJsonObject = state;
  for (let i = 0; i < segments.length - 1; i++) {
    const segment = segments[i]!;
    const existing = cursor[segment];
    if (existing === undefined) {
      if (effect.op !== 'set') {
        return; // `add` cannot reach the leaf — skip.
      }
      cursor[segment] = {};
      cursor = cursor[segment] as MutableJsonObject;
    } else if (isPlainObject(existing)) {
      cursor = existing as MutableJsonObject;
    } else {
      return; // non-object intermediate — skip (never clobber).
    }
  }
  const leaf = segments[segments.length - 1]!;
  if (effect.op === 'set') {
    cursor[leaf] = effect.value;
  } else {
    const current = cursor[leaf];
    if (
      typeof current === 'number' &&
      Number.isFinite(current) &&
      typeof effect.value === 'number' &&
      Number.isFinite(effect.value)
    ) {
      cursor[leaf] = current + effect.value;
    }
  }
}
