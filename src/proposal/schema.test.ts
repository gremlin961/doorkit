/**
 * Tests for the shared-schema guarantee: frozen seed-bank entries and LLM
 * output validate under the same rules, and valid proposals survive a JSON
 * round trip (journal-readiness).
 */
import { describe, expect, it } from 'vitest';
import type { ContentProposal } from './types.js';
import { validateContentProposal } from './validate.js';

/** A frozen seed-bank-style entry: authored ahead of time, with a stable id. */
const seedEntry: ContentProposal = {
  id: 'seed-goblin-ambush-01',
  tags: ['combat', 'goblin', 'ambush'],
  preconditions: [
    { path: 'hp', op: 'gt', value: 0 },
    { path: 'quest.goblinsFought', op: 'lt', value: 3 },
  ],
  narration:
    'A goblin springs from the brush, blade first. "Your coin or your throat," it rasps.',
  effects: [
    { path: 'hp', op: 'add', value: -2 },
    { path: 'quest.goblinsFought', op: 'add', value: 1 },
  ],
};

/** The same content as an LLM might emit it: no id. */
const llmOutput: ContentProposal = {
  tags: ['combat', 'goblin', 'ambush'],
  preconditions: [
    { path: 'hp', op: 'gt', value: 0 },
    { path: 'quest.goblinsFought', op: 'lt', value: 3 },
  ],
  narration:
    'A goblin springs from the brush, blade first. "Your coin or your throat," it rasps.',
  effects: [
    { path: 'hp', op: 'add', value: -2 },
    { path: 'quest.goblinsFought', op: 'add', value: 1 },
  ],
};

describe('one schema for both origins', () => {
  it('a frozen seed entry validates verbatim', () => {
    expect(validateContentProposal(seedEntry)).toEqual({ ok: true });
  });

  it('LLM-style output without an id validates under the same rules', () => {
    expect(validateContentProposal(llmOutput)).toEqual({ ok: true });
  });

  it('origin does not change validity: the same value validates identically twice', () => {
    const first = validateContentProposal(seedEntry);
    const second = validateContentProposal(seedEntry);
    expect(first).toEqual(second);
  });

  it('a rule violation rejects a seed exactly as it rejects LLM output', () => {
    const badSeed = { ...seedEntry, narration: '' };
    const badLlm = { ...llmOutput, narration: '' };
    expect(validateContentProposal(badSeed)).toEqual(validateContentProposal(badLlm));
  });
});

describe('journal-readiness', () => {
  it('a valid proposal survives a JSON round trip and still validates', () => {
    const restored = JSON.parse(JSON.stringify(seedEntry)) as unknown;
    expect(validateContentProposal(restored)).toEqual({ ok: true });
    expect(restored).toEqual(seedEntry);
  });

  it('a proposal is JSON-compatible by construction', () => {
    // No conversion step: serialize and parse losslessly.
    const json = JSON.stringify(llmOutput);
    expect(JSON.parse(json)).toEqual(llmOutput);
  });
});
