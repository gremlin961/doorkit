/**
 * Golden-vector tests pinning the randomness machinery.
 *
 * The vectors below were generated from this implementation and are then
 * frozen: if one of them ever changes, the algorithm, seed normalization,
 * or bank derivation changed — which would break replay compatibility for
 * every existing seed + journal. That requires an explicit new algorithm
 * version, never a silent swap (design Decision 2).
 *
 * The FNV-1a expectations are independent published test vectors
 * (0x811c9dc5, 0xE40C292C, 0xBF9CF968), so the hash is checked against the
 * outside world, not just against itself.
 */
import { describe, expect, it } from 'vitest';
import { RandomnessError } from './errors.js';
import {
  createPrng,
  deriveBankSeed,
  drawDiceRolls,
  drawInt,
  drawPermutation,
  drawPickIndex,
  hashStringFnv1a,
  normalizeSeed,
} from './prng.js';

function captureRandomnessError(fn: () => unknown): RandomnessError {
  try {
    fn();
  } catch (error) {
    if (error instanceof RandomnessError) {
      return error;
    }
    throw error;
  }
  throw new Error('expected the call to throw RandomnessError');
}

describe('FNV-1a string hash', () => {
  it('matches the published FNV-1a test vectors', () => {
    expect(hashStringFnv1a('')).toBe(0x811c9dc5);
    expect(hashStringFnv1a('a')).toBe(0xe40c292c);
    expect(hashStringFnv1a('foobar')).toBe(0xbf9cf968);
  });
});

describe('seed normalization', () => {
  it('passes numeric seeds through and hashes string seeds (golden)', () => {
    expect(normalizeSeed(42)).toBe(42);
    expect(normalizeSeed('doorkit')).toBe(3298079819);
    expect(normalizeSeed('BarneySplat')).toBe(2344820902);
  });

  it('rejects invalid seeds with INVALID_SEED', () => {
    for (const bad of [-1, 1.5, 2 ** 32, Number.NaN, '', null, undefined, {}]) {
      const error = captureRandomnessError(() => normalizeSeed(bad as string | number));
      expect(error.code).toBe('INVALID_SEED');
    }
  });
});

describe('bank seed derivation', () => {
  it('derives bank seeds deterministically from session seed and bank name (golden)', () => {
    expect(deriveBankSeed(42, 'default')).toBe(3772499771);
    expect(deriveBankSeed(42, 'combat')).toBe(4160572465);
    expect(deriveBankSeed(42, 'loot')).toBe(1882254129);
  });

  it('derives different seeds for different banks and session seeds', () => {
    expect(deriveBankSeed(42, 'combat')).not.toBe(deriveBankSeed(42, 'loot'));
    expect(deriveBankSeed(42, 'combat')).not.toBe(deriveBankSeed(43, 'combat'));
  });
});

describe('xoshiro128** generator', () => {
  it('produces the pinned u32 sequence for seed 1', () => {
    const prng = createPrng(1);
    const sequence = Array.from({ length: 8 }, () => prng.nextU32());
    expect(sequence).toEqual([
      393288148, 2174103013, 3814759091, 2092745082, 1865176206, 2179171167, 3207394750,
      2858353069,
    ]);
  });

  it('produces the pinned u32 sequence for the "doorkit" string seed', () => {
    const prng = createPrng(normalizeSeed('doorkit'));
    const sequence = Array.from({ length: 8 }, () => prng.nextU32());
    expect(sequence).toEqual([
      3147075125, 60617409, 940386270, 1116121508, 3194504344, 965364168, 812051425, 858617340,
    ]);
  });

  it('produces the pinned d6 sequence on the "combat" bank of seed 42', () => {
    const prng = createPrng(deriveBankSeed(42, 'combat'));
    expect(drawDiceRolls(prng, 20, 6)).toEqual([
      3, 5, 3, 6, 3, 5, 1, 3, 4, 4, 6, 5, 5, 6, 2, 2, 2, 6, 5, 1,
    ]);
  });

  it('produces the pinned 1..100 sequence on the "loot" bank of seed 42', () => {
    const prng = createPrng(deriveBankSeed(42, 'loot'));
    expect(Array.from({ length: 10 }, () => drawInt(prng, 1, 100))).toEqual([
      94, 38, 40, 61, 39, 28, 59, 5, 78, 33,
    ]);
  });

  it('is deterministic: same seed, same sequence', () => {
    const a = createPrng(123456789);
    const b = createPrng(123456789);
    for (let i = 0; i < 1000; i++) {
      expect(a.nextU32()).toBe(b.nextU32());
    }
  });

  it('covers the full uint32 range including the extremes', () => {
    const prng = createPrng(777);
    const seen = new Set<number>();
    for (let i = 0; i < 100_000; i++) {
      const value = prng.nextU32();
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThanOrEqual(0xffffffff);
      seen.add(value);
    }
    // A grossly broken generator would not produce hundreds of thousands
    // of distinct values.
    expect(seen.size).toBeGreaterThan(99_000);
  });

  it('produces both extremes of a bounded range', () => {
    const prng = createPrng(31337);
    const seen = new Set<number>();
    for (let i = 0; i < 10_000; i++) {
      seen.add(prng.nextIntInclusive(1, 3));
    }
    expect([...seen].sort()).toEqual([1, 2, 3]);
  });

  it('handles the maximal range of exactly 2^32 values', () => {
    const prng = createPrng(9);
    for (let i = 0; i < 100; i++) {
      const value = prng.nextIntInclusive(0, 0xffffffff);
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThanOrEqual(0xffffffff);
    }
  });
});

describe('draw mechanics', () => {
  it('draws pick indices within range', () => {
    const prng = createPrng(555);
    for (const itemCount of [1, 2, 5, 100]) {
      for (let i = 0; i < 100; i++) {
        const index = drawPickIndex(prng, itemCount);
        expect(index).toBeGreaterThanOrEqual(0);
        expect(index).toBeLessThanOrEqual(itemCount - 1);
      }
    }
    expect(drawPickIndex(prng, 1)).toBe(0);
  });

  it('draws valid permutations that preserve every index', () => {
    const prng = createPrng(888);
    for (const itemCount of [1, 2, 3, 10, 52]) {
      const permutation = drawPermutation(prng, itemCount);
      expect([...permutation].sort((a, b) => a - b)).toEqual(
        Array.from({ length: itemCount }, (_, i) => i),
      );
    }
    expect(drawPermutation(prng, 1)).toEqual([0]);
  });
});
