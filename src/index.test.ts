import { describe, expect, it } from 'vitest';
import { DOORKIT_VERSION } from './index.js';
import {
  CONTENT_PROPOSAL_SCHEMA_VERSION,
  createJournal,
  createRandomness,
  DICE_ROLLED,
  validateContentProposal,
} from './index.js';

describe('toolchain smoke', () => {
  it('runs vitest against strict-mode ESM TypeScript', () => {
    expect(DOORKIT_VERSION).toBeTypeOf('string');
  });
});

describe('event journal (package root export)', () => {
  it('exposes the journal API from the package root', () => {
    const journal = createJournal();
    const event = journal.append(DICE_ROLLED, { rolls: [6] });
    expect(event.seq).toBe(1);
    expect(journal.events).toEqual([event]);
  });
});

describe('randomness service (package root export)', () => {
  it('exposes the randomness API from the package root', () => {
    const journal = createJournal();
    const service = createRandomness({ seed: 'root-export', journal });
    const { rolls, total } = service.rollDice(2, 6);
    expect(rolls).toHaveLength(2);
    expect(total).toBe(rolls[0]! + rolls[1]!);
    expect(journal.events).toHaveLength(1);
    expect(journal.events[0]!.type).toBe(DICE_ROLLED);
  });
});

describe('content proposal schema (package root export)', () => {
  it('exposes the proposal schema and validator from the package root', () => {
    expect(CONTENT_PROPOSAL_SCHEMA_VERSION).toBe(1);
    const proposal = {
      tags: ['combat'],
      preconditions: [{ path: 'hp', op: 'gt', value: 0 }],
      narration: 'The goblin lunges.',
      effects: [{ path: 'hp', op: 'add', value: -2 }],
    };
    expect(validateContentProposal(proposal)).toEqual({ ok: true });
  });
});
