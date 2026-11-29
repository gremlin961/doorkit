/**
 * Path resolution and comparison semantics for precondition evaluation.
 *
 * Preconditions address game state generically through dot paths of
 * identifier segments (the grammar the proposal schema fixes). Resolution
 * walks plain objects only: a missing property, a non-object intermediate,
 * or an array (no index paths in v1) resolves to absent. Equality is deep
 * over JSON values, so `eq` conditions can compare structured state.
 */
import { isPlainObject } from '../journal/index.js';
import type { JsonObject, JsonValue } from '../journal/index.js';

/**
 * Resolves a dot path against a plain JSON object. Returns the value at
 * the path, or `undefined` when any segment is absent — a missing
 * property, a non-object intermediate, or an attempt to index an array.
 */
export function resolvePath(state: JsonObject, path: string): JsonValue | undefined {
  let current: JsonValue = state;
  for (const segment of path.split('.')) {
    if (!isPlainObject(current)) {
      return undefined;
    }
    if (!(segment in current)) {
      return undefined;
    }
    current = current[segment]!;
  }
  return current;
}

/**
 * Deep equality over JSON values: primitives strictly equal, arrays
 * element-wise, plain objects key-wise. Deterministic and total.
 */
export function deepEqual(a: unknown, b: unknown): boolean {
  if (a === b) {
    return true;
  }
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((value, i) => deepEqual(value, b[i]));
  }
  if (isPlainObject(a) && isPlainObject(b)) {
    const keysA = Object.keys(a);
    const keysB = Object.keys(b);
    return (
      keysA.length === keysB.length &&
      keysA.every((key) => key in b && deepEqual(a[key], b[key]))
    );
  }
  return false;
}

/**
 * Compact, safe display of a value for rejection reasons: JSON text for
 * JSON-compatible values, the type name otherwise. Never throws.
 */
export function display(value: unknown): string {
  if (typeof value === 'string') {
    return JSON.stringify(value);
  }
  if (
    value === null ||
    typeof value === 'number' ||
    typeof value === 'boolean' ||
    Array.isArray(value) ||
    isPlainObject(value)
  ) {
    try {
      return JSON.stringify(value) ?? String(value);
    } catch {
      return typeof value;
    }
  }
  return typeof value;
}
