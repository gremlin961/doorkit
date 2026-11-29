/**
 * Randomness machinery: the xoshiro128** generator, seed derivation, and
 * the draw mechanics every service draw is built from.
 *
 * The algorithm is FROZEN for v1 and pinned by golden test vectors
 * (`prng.test.ts`): the generator, seed normalization, and bank-seed
 * derivation must never change silently, or old seeds + journals would
 * replay differently. If the algorithm ever changes, it must ship as an
 * explicitly selected new algorithm version — never a swap in place.
 *
 * Everything here is integer-only (via `Math.imul` and `>>> 0`), so
 * results are identical across platforms. There is no `Math.random`, no
 * clock, no ambient entropy anywhere in DoorKit core.
 */
import { RandomnessError } from './errors.js';

/** Rotates a 32-bit value left by k bits. */
function rotl(x: number, k: number): number {
  return ((x << k) | (x >>> (32 - k))) >>> 0;
}

/**
 * splitmix32: sequences a 32-bit counter through an avalanche to produce
 * independent-looking 32-bit outputs. Used to expand a seed into the
 * generator's 128-bit state and to derive bank seeds.
 */
function splitmix32Next(counter: { value: number }): number {
  counter.value = (counter.value + 0x9e3779b9) >>> 0;
  let z = counter.value;
  z = Math.imul(z ^ (z >>> 16), 0x21f0aaad) >>> 0;
  z = Math.imul(z ^ (z >>> 15), 0x735a2d97) >>> 0;
  return (z ^ (z >>> 15)) >>> 0;
}

/**
 * FNV-1a over the UTF-8 bytes of a string — the deterministic string hash
 * used for seed normalization and bank-name derivation.
 */
export function hashStringFnv1a(text: string): number {
  const bytes = new TextEncoder().encode(text);
  let hash = 0x811c9dc5;
  for (const byte of bytes) {
    hash = (hash ^ byte) >>> 0;
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash >>> 0;
}

/**
 * Normalizes a session seed to a uint32: numbers must be non-negative
 * integers below 2^32; strings are hashed with FNV-1a over their UTF-8
 * bytes (the empty string is rejected as a likely-unset configuration).
 */
export function normalizeSeed(seed: string | number): number {
  if (typeof seed === 'number') {
    if (!Number.isInteger(seed) || seed < 0 || seed > 0xffffffff) {
      throw new RandomnessError(
        'INVALID_SEED',
        'seed must be a non-negative integer below 2^32 or a non-empty string',
      );
    }
    return seed >>> 0;
  }
  if (typeof seed === 'string') {
    if (seed.length === 0) {
      throw new RandomnessError(
        'INVALID_SEED',
        'seed must be a non-negative integer below 2^32 or a non-empty string',
      );
    }
    return hashStringFnv1a(seed);
  }
  throw new RandomnessError(
    'INVALID_SEED',
    'seed must be a non-negative integer below 2^32 or a non-empty string',
  );
}

/**
 * Derives a bank's seed from the normalized session seed and the bank
 * name: the bank name's FNV-1a hash, rotated, is mixed with the session
 * seed through splitmix32. Pinned by golden vectors.
 */
export function deriveBankSeed(sessionSeed: number, bankName: string): number {
  const bankHash = hashStringFnv1a(bankName);
  const mixer = { value: (sessionSeed ^ rotl(bankHash, 16)) >>> 0 };
  return splitmix32Next(mixer);
}

/** A seeded xoshiro128** stream with unbiased bounded-integer draws. */
export interface Prng {
  /** Next uniform unsigned 32-bit value. */
  nextU32(): number;
  /**
   * Next uniform integer in the closed range [min, max], derived by
   * rejection sampling — never naive modulo, which would favor low values.
   */
  nextIntInclusive(min: number, max: number): number;
}

/**
 * Creates a xoshiro128** stream seeded through splitmix32. The all-zero
 * state (which xoshiro cannot escape) is unreachable here: splitmix32
 * maps four consecutive counter values to zero only if all four counter
 * values are 0, which cannot happen for consecutive values.
 */
export function createPrng(seed: number): Prng {
  const state = new Uint32Array(4);
  const mixer = { value: seed >>> 0 };
  for (let i = 0; i < 4; i++) {
    state[i] = splitmix32Next(mixer);
  }

  function nextU32(): number {
    const result = Math.imul(rotl(Math.imul(state[1]!, 5), 7), 9) >>> 0;
    const t = (state[1]! << 9) >>> 0;
    state[2] = (state[2]! ^ state[0]!) >>> 0;
    state[3] = (state[3]! ^ state[1]!) >>> 0;
    state[1] = (state[1]! ^ state[2]!) >>> 0;
    state[0] = (state[0]! ^ state[3]!) >>> 0;
    state[2] = (state[2]! ^ t) >>> 0;
    state[3] = rotl(state[3]!, 11);
    return result;
  }

  function nextIntInclusive(min: number, max: number): number {
    const range = max - min + 1;
    // Rejection sampling: values at or above the largest multiple of the
    // range that fits in 2^32 are redrawn, so every value in the range is
    // equally likely. (A range of exactly 2^32 accepts every draw.)
    const limit = Math.floor(0x100000000 / range) * range;
    let value = nextU32();
    while (value >= limit) {
      value = nextU32();
    }
    return min + (value % range);
  }

  return { nextU32, nextIntInclusive };
}

// --- Draw mechanics shared by the service (produce + record) and resume
// (re-execute + verify). Each function consumes a deterministic number of
// underlying u32 draws for a given shape, which is what makes re-execution
// reproduce the original outcome exactly.

/** Rolls `count` dice with `sides` sides each. */
export function drawDiceRolls(bank: Prng, count: number, sides: number): number[] {
  const rolls: number[] = [];
  for (let i = 0; i < count; i++) {
    rolls.push(bank.nextIntInclusive(1, sides));
  }
  return rolls;
}

/** Draws one uniform integer in [min, max]. */
export function drawInt(bank: Prng, min: number, max: number): number {
  return bank.nextIntInclusive(min, max);
}

/**
 * Draws a pick index for `itemCount` items. A single item needs no
 * randomness; the index is 0.
 */
export function drawPickIndex(bank: Prng, itemCount: number): number {
  return itemCount === 1 ? 0 : bank.nextIntInclusive(0, itemCount - 1);
}

/**
 * Draws a Fisher–Yates permutation of `itemCount` items, returned as
 * `permutation[p]` = original index of the element at result position `p`.
 * Tracking indices through the swaps (rather than recovering them from
 * values afterwards) keeps the permutation exact even with duplicate
 * elements. A single item needs no randomness.
 */
export function drawPermutation(bank: Prng, itemCount: number): number[] {
  const permutation: number[] = [];
  for (let i = 0; i < itemCount; i++) {
    permutation.push(i);
  }
  for (let i = itemCount - 1; i >= 1; i--) {
    const j = bank.nextIntInclusive(0, i);
    const tmp = permutation[i]!;
    permutation[i] = permutation[j]!;
    permutation[j] = tmp;
  }
  return permutation;
}
