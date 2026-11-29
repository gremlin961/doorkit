import { describe, expect, it } from 'vitest';
import { DOORKIT_VERSION } from './index.js';
import {
  CONTENT_PROPOSAL_SCHEMA_VERSION,
  coreEventTypeDefinitions,
  createEventTypeRegistry,
  createJournal,
  createRandomness,
  createTurnLoop,
  createValidationGate,
  DICE_ROLLED,
  turnEventDefinitions,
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

describe('validation gate (package root export)', () => {
  it('exposes the gate from the package root and journals its decision', () => {
    const journal = createJournal();
    const gate = createValidationGate({ journal });
    const decision = gate.evaluate(
      {
        tags: ['combat'],
        preconditions: [{ path: 'hp', op: 'gt', value: 0 }],
        narration: 'The goblin lunges.',
        effects: [{ path: 'hp', op: 'add', value: -2 }],
      },
      { hp: 10 },
    );
    expect(decision.accepted).toBe(true);
    expect(journal.events).toHaveLength(1);
    expect(journal.events[0]!.type).toBe('content.accepted');
  });
});

describe('turn loop (package root export)', () => {
  it('exposes the loop from the package root and runs a declared turn', () => {
    const journal = createJournal(
      createEventTypeRegistry([...coreEventTypeDefinitions, ...turnEventDefinitions]),
    );
    const loop = createTurnLoop({ journal, gate: createValidationGate({ journal }) });
    const result = loop.runTurn({
      turn: 1,
      phases: ['action'],
      state: { gold: 100 },
      source: () => ({
        tags: ['tavern'],
        preconditions: [{ path: 'gold', op: 'gte', value: 50 }],
        narration: 'You buy the room a round.',
        effects: [{ path: 'gold', op: 'add', value: -50 }],
      }),
    });
    expect(result.state).toEqual({ gold: 50 });
    expect(result.phases[0]!.status).toBe('completed');
    expect(journal.events.map((event) => event.type)).toEqual([
      'turn.started',
      'content.accepted',
      'state.delta',
      'turn.phase_completed',
    ]);
  });
});
