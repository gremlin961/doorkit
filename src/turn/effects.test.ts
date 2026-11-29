/**
 * Tests for effect application semantics: the shared case table proving
 * the gate's applicability verdict (`effectIssue`) and the applier's
 * outcome (`applyEffects`) agree on every case, plus purity.
 */
import { describe, expect, it } from 'vitest';
import type { JsonObject } from '../journal/index.js';
import type { ProposalEffect } from '../proposal/index.js';
import { applyEffects, effectIssue } from './effects.js';

interface Case {
  readonly name: string;
  readonly state: JsonObject;
  readonly effect: ProposalEffect;
  /** The expected issue, or null when applicable. */
  readonly issue: string | null;
  /** The expected state after applying, when applicable. */
  readonly expected?: JsonObject;
}

const cases: Case[] = [
  {
    name: 'add to a missing path',
    state: {},
    effect: { path: 'gold', op: 'add', value: 5 },
    issue: 'path "gold" is missing from state',
  },
  {
    name: 'add to an existing number',
    state: { gold: 10 },
    effect: { path: 'gold', op: 'add', value: 5 },
    issue: null,
    expected: { gold: 15 },
  },
  {
    name: 'add with a negative value',
    state: { gold: 10 },
    effect: { path: 'gold', op: 'add', value: -50 },
    issue: null,
    expected: { gold: -40 },
  },
  {
    name: 'add to a string',
    state: { gold: 'ten' },
    effect: { path: 'gold', op: 'add', value: 5 },
    issue: 'path "gold" is not a number',
  },
  {
    name: 'add to null',
    state: { gold: null },
    effect: { path: 'gold', op: 'add', value: 5 },
    issue: 'path "gold" is not a number',
  },
  {
    name: 'add to Infinity',
    state: { gold: Number.POSITIVE_INFINITY },
    effect: { path: 'gold', op: 'add', value: 5 },
    issue: 'path "gold" is not a number',
  },
  {
    name: 'add with a string value',
    state: { gold: 10 },
    effect: { path: 'gold', op: 'add', value: 'five' },
    issue: 'value must be a finite number for "add"',
  },
  {
    name: 'set into absent intermediates',
    state: {},
    effect: { path: 'quest.stage', op: 'set', value: 2 },
    issue: null,
    expected: { quest: { stage: 2 } },
  },
  {
    name: 'set over an existing nested path',
    state: { quest: { stage: 1 } },
    effect: { path: 'quest.stage', op: 'set', value: 2 },
    issue: null,
    expected: { quest: { stage: 2 } },
  },
  {
    name: 'set across a string intermediate',
    state: { quest: 'active' },
    effect: { path: 'quest.stage', op: 'set', value: 2 },
    issue: 'path "quest" is not an object',
  },
  {
    name: 'set across a null intermediate',
    state: { quest: null },
    effect: { path: 'quest.stage', op: 'set', value: 2 },
    issue: 'path "quest" is not an object',
  },
  {
    name: 'set across an array intermediate',
    state: { party: ['Rook'] },
    effect: { path: 'party.leader', op: 'set', value: 'Rook' },
    issue: 'path "party" is not an object',
  },
  {
    name: 'add through absent intermediates',
    state: {},
    effect: { path: 'quest.stage', op: 'add', value: 1 },
    issue: 'path "quest.stage" is missing from state',
  },
  {
    name: 'set a deep value',
    state: { deep: { a: { b: 1 } } },
    effect: { path: 'deep.a.b', op: 'set', value: 'x' },
    issue: null,
    expected: { deep: { a: { b: 'x' } } },
  },
  {
    name: 'add deep',
    state: { deep: { a: { b: 1 } } },
    effect: { path: 'deep.a.b', op: 'add', value: -1 },
    issue: null,
    expected: { deep: { a: { b: 0 } } },
  },
  {
    name: 'set a single-segment path',
    state: { hp: 10 },
    effect: { path: 'hp', op: 'set', value: 0 },
    issue: null,
    expected: { hp: 0 },
  },
  {
    name: 'set an object value',
    state: {},
    effect: { path: 'loadout', op: 'set', value: { weapon: 'sword' } },
    issue: null,
    expected: { loadout: { weapon: 'sword' } },
  },
];

describe('gate/applier agreement', () => {
  for (const testCase of cases) {
    it(`${testCase.name}: issue=${testCase.issue === null ? 'none' : JSON.stringify(testCase.issue)}`, () => {
      expect(effectIssue(testCase.effect, testCase.state)).toBe(testCase.issue);
      const before = structuredClone(testCase.state);
      const after = applyEffects(testCase.state, [testCase.effect]);
      if (testCase.issue === null) {
        // Applicable: the applier produces exactly the expected state.
        expect(after).toEqual(testCase.expected);
      } else {
        // Not applicable: the applier is a no-op — the gate would have
        // rejected the proposal, so live play never reaches the applier.
        expect(after).toEqual(before);
      }
      // The applier never mutates its input.
      expect(testCase.state).toEqual(before);
    });
  }

  it('applies multiple effects in order', () => {
    const state: JsonObject = { gold: 100, hp: 10 };
    const after = applyEffects(state, [
      { path: 'gold', op: 'add', value: -50 },
      { path: 'location', op: 'set', value: 'tavern' },
      { path: 'gold', op: 'add', value: -10 },
    ]);
    expect(after).toEqual({ gold: 40, hp: 10, location: 'tavern' });
    expect(state).toEqual({ gold: 100, hp: 10 });
  });

  it('an empty effect list returns an equal state', () => {
    const state: JsonObject = { gold: 1 };
    expect(applyEffects(state, [])).toEqual(state);
  });
});
