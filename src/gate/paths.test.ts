/**
 * Tests for dot-path resolution and deep equality — the semantics
 * precondition evaluation rests on.
 */
import { describe, expect, it } from 'vitest';
import { deepEqual, display, resolvePath } from './paths.js';

const state = {
  gold: 75,
  player: { name: 'Rook', purse: { gold: 20 } },
  party: ['Rook', 'Ash'],
  nothing: null,
};

describe('resolvePath', () => {
  it('resolves nested paths through plain objects', () => {
    expect(resolvePath(state, 'gold')).toBe(75);
    expect(resolvePath(state, 'player.name')).toBe('Rook');
    expect(resolvePath(state, 'player.purse.gold')).toBe(20);
  });

  it('returns undefined for missing properties and non-object intermediates', () => {
    expect(resolvePath(state, 'silver')).toBeUndefined();
    expect(resolvePath(state, 'player.purse.silver')).toBeUndefined();
    expect(resolvePath(state, 'gold.below')).toBeUndefined(); // number intermediate
    expect(resolvePath(state, 'nothing.below')).toBeUndefined(); // null intermediate
  });

  it('does not index arrays: named segments on arrays are absent', () => {
    expect(resolvePath(state, 'party.Rook')).toBeUndefined();
    expect(resolvePath(state, 'party.0')).toBeUndefined(); // grammar forbids digit-leading segments anyway
  });

  it('treats null as a present value at the final segment', () => {
    expect(resolvePath(state, 'nothing')).toBeNull();
  });
});

describe('deepEqual', () => {
  it('compares primitives strictly', () => {
    expect(deepEqual(1, 1)).toBe(true);
    expect(deepEqual('a', 'a')).toBe(true);
    expect(deepEqual(1, '1')).toBe(false);
    expect(deepEqual(null, undefined)).toBe(false);
  });

  it('compares arrays element-wise and objects key-wise', () => {
    expect(deepEqual([1, [2, 3]], [1, [2, 3]])).toBe(true);
    expect(deepEqual([1, 2], [2, 1])).toBe(false);
    expect(deepEqual({ a: 1, b: { c: 2 } }, { b: { c: 2 }, a: 1 })).toBe(true);
    expect(deepEqual({ a: 1 }, { a: 1, b: 2 })).toBe(false);
    expect(deepEqual({ a: 1 }, { b: 1 })).toBe(false);
  });

  it('distinguishes arrays from objects', () => {
    expect(deepEqual([1, 2], { 0: 1, 1: 2 })).toBe(false);
  });
});

describe('display', () => {
  it('renders JSON text for JSON-compatible values and type names otherwise', () => {
    expect(display('tavern')).toBe('"tavern"');
    expect(display(25)).toBe('25');
    expect(display(null)).toBe('null');
    expect(display([1, 2])).toBe('[1,2]');
    expect(display(undefined)).toBe('undefined');
    expect(display(() => 'fn')).toBe('function');
    expect(display(new Date())).toBe('object');
    expect(display(Symbol('x'))).toBe('symbol');
  });
});
