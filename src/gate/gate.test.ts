/**
 * Tests for the Validation Gate: the fixed check order (schema → caps →
 * legality), journaled decisions, read-only state evaluation, determinism,
 * and the typed error boundary.
 */
import { describe, expect, it } from 'vitest';
import {
  CONTENT_ACCEPTED,
  CONTENT_REJECTED,
  createJournal,
} from '../journal/index.js';
import type { Journal, JsonObject } from '../journal/index.js';
import { validateContentProposal } from '../proposal/index.js';
import type { ContentProposal } from '../proposal/index.js';
import { GateError } from './errors.js';
import { createValidationGate } from './gate.js';
import { deepEqual } from './paths.js';
import type { GateDecision, GateEvaluateOptions } from './types.js';

function captureGateError(fn: () => unknown): GateError {
  try {
    fn();
  } catch (error) {
    if (error instanceof GateError) {
      return error;
    }
    throw error;
  }
  throw new Error('expected the call to throw GateError');
}

/** A minimal valid proposal to mutate per test. */
function validProposal(overrides: Partial<ContentProposal> = {}): ContentProposal {
  return {
    tags: ['combat'],
    preconditions: [{ path: 'gold', op: 'gte', value: 50 }],
    narration: 'The merchant eyes your purse and nods.',
    effects: [{ path: 'gold', op: 'add', value: -50 }],
    ...overrides,
  };
}

/** A plain game state for the tests. */
function gameState(overrides: JsonObject = {}): JsonObject {
  return { gold: 75, hp: 10, location: 'tavern', ...overrides };
}

function decisions(journal: Journal): { type: string; payload: JsonObject }[] {
  return journal.events.map((event) => ({
    type: event.type,
    payload: event.payload as JsonObject,
  }));
}

describe('acceptance', () => {
  it('accepts a legal proposal and journals content.accepted', () => {
    const journal = createJournal();
    const gate = createValidationGate({ journal });
    const proposal = validProposal();
    const decision = gate.evaluate(proposal, gameState(), { request: 'buy round' });

    expect(decision.accepted).toBe(true);
    expect(decision.reasons).toEqual([]);
    expect(decision.proposal).toEqual(proposal);

    const [event] = decisions(journal);
    expect(event.type).toBe(CONTENT_ACCEPTED);
    expect(event.payload.proposal).toEqual(proposal);
    expect(event.payload.request).toBe('buy round');
  });

  it('accepts when every precondition holds', () => {
    const journal = createJournal();
    const gate = createValidationGate({ journal });
    const decision = gate.evaluate(
      validProposal({
        preconditions: [
          { path: 'gold', op: 'gte', value: 50 },
          { path: 'location', op: 'eq', value: 'tavern' },
          { path: 'hp', op: 'gt', value: 0 },
          { path: 'metWizard', op: 'missing' },
        ],
      }),
      gameState(),
    );
    expect(decision.accepted).toBe(true);
  });

  it('deep-equality eq compares structured state', () => {
    const journal = createJournal();
    const gate = createValidationGate({ journal });
    const decision = gate.evaluate(
      validProposal({
        preconditions: [{ path: 'loadout', op: 'eq', value: { weapon: 'sword', shield: true } }],
      }),
      gameState({ loadout: { shield: true, weapon: 'sword' } }),
    );
    expect(decision.accepted).toBe(true);
  });
});

describe('schema validation comes first', () => {
  it('rejects invalid proposals with exactly the schema reasons', () => {
    const journal = createJournal();
    const gate = createValidationGate({ journal, caps: { maxTags: 1 } });
    const malformed = {
      tags: ['Bad Tag'],
      preconditions: [{ path: 'gold', op: 'gte', value: 99999 }], // would also fail legality
      narration: '',
      effects: [],
      extra: 1,
    };
    const decision = gate.evaluate(malformed, gameState());
    expect(decision.accepted).toBe(false);
    const schemaResult = validateContentProposal(malformed);
    expect(schemaResult.ok).toBe(false);
    if (!schemaResult.ok) {
      expect(decision.reasons).toEqual(schemaResult.reasons);
    }
    // Caps and legality were not evaluated: no cap or precondition reasons.
    expect(decision.reasons.every((reason) => !reason.includes('cap'))).toBe(true);
    expect(decision.reasons.every((reason) => !reason.includes('preconditions['))).toBe(true);
  });

  it('rejects non-object proposals without throwing, journaling evidence', () => {
    const journal = createJournal();
    const gate = createValidationGate({ journal });
    const garbage: unknown[] = [null, 42, 'proposal', [1, 2], true, () => 'fn', new Date()];
    for (const value of garbage) {
      const decision = gate.evaluate(value, gameState());
      expect(decision.accepted).toBe(false);
      expect(decision.reasons).toContain('proposal must be a JSON object');
    }
    const payloads = decisions(journal).map((event) => event.payload);
    expect(payloads).toHaveLength(garbage.length);
    expect(payloads[0]!.proposal).toEqual({ received: null });
    expect(payloads[1]!.proposal).toEqual({ received: 42 });
    expect(payloads[2]!.proposal).toEqual({ received: 'proposal' });
    expect(payloads[3]!.proposal).toEqual({ received: [1, 2] });
    expect(payloads[5]!.proposal).toEqual({ received: 'function' });
    expect(payloads[6]!.proposal).toEqual({ received: 'object' });
  });
});

describe('game legality', () => {
  it('rejects unmet comparisons with a reason naming the precondition', () => {
    const journal = createJournal();
    const gate = createValidationGate({ journal });
    const decision = gate.evaluate(validProposal(), gameState({ gold: 25 }));
    expect(decision.accepted).toBe(false);
    expect(decision.reasons).toEqual([
      'preconditions[0] failed: expected gold gte 50, got 25',
    ]);
    const [event] = decisions(journal);
    expect(event.type).toBe(CONTENT_REJECTED);
    expect(event.payload.reasons).toEqual(decision.reasons);
    expect(event.payload.proposal).toEqual(validProposal());
  });

  it('fails comparisons on missing paths', () => {
    const journal = createJournal();
    const gate = createValidationGate({ journal });
    const decision = gate.evaluate(
      validProposal({ preconditions: [{ path: 'silver', op: 'gte', value: 1 }] }),
      gameState(),
    );
    expect(decision.reasons).toEqual([
      'preconditions[0] failed: path "silver" is missing from state',
    ]);
  });

  it('requires finite numbers for ordering ops', () => {
    const journal = createJournal();
    const gate = createValidationGate({ journal });
    const decision = gate.evaluate(
      validProposal({ preconditions: [{ path: 'location', op: 'lt', value: 'tavern' }] }),
      gameState(),
    );
    expect(decision.reasons).toEqual([
      'preconditions[0] failed: ordering op "lt" requires finite numbers, got "tavern" and "tavern"',
    ]);
  });

  it('supports every comparison op', () => {
    const journal = createJournal();
    const gate = createValidationGate({ journal });
    const state = gameState({ gold: 50, hp: 3 });
    const cases: [ContentProposal['preconditions'], boolean][] = [
      [[{ path: 'gold', op: 'eq', value: 50 }], true],
      [[{ path: 'gold', op: 'eq', value: 51 }], false],
      [[{ path: 'gold', op: 'ne', value: 50 }], false],
      [[{ path: 'gold', op: 'ne', value: 51 }], true],
      [[{ path: 'gold', op: 'lt', value: 51 }], true],
      [[{ path: 'gold', op: 'lt', value: 50 }], false],
      [[{ path: 'gold', op: 'lte', value: 50 }], true],
      [[{ path: 'gold', op: 'gt', value: 49 }], true],
      [[{ path: 'gold', op: 'gt', value: 50 }], false],
      [[{ path: 'gold', op: 'gte', value: 50 }], true],
    ];
    for (const [preconditions, shouldAccept] of cases) {
      const decision = gate.evaluate(validProposal({ preconditions }), state);
      expect(decision.accepted).toBe(shouldAccept);
    }
  });

  it('supports existence ops', () => {
    const journal = createJournal();
    const gate = createValidationGate({ journal });
    const state = gameState({ metWizard: true, curse: null });
    expect(
      gate.evaluate(
        validProposal({ preconditions: [{ path: 'metWizard', op: 'exists' }] }),
        state,
      ).accepted,
    ).toBe(true);
    expect(
      gate.evaluate(
        validProposal({ preconditions: [{ path: 'curse', op: 'exists' }] }),
        state,
      ).accepted,
    ).toBe(true); // null is a present JSON value
    expect(
      gate.evaluate(
        validProposal({ preconditions: [{ path: 'metWizard', op: 'missing' }] }),
        state,
      ).accepted,
    ).toBe(false);
    expect(
      gate.evaluate(
        validProposal({ preconditions: [{ path: 'dragon', op: 'missing' }] }),
        state,
      ).accepted,
    ).toBe(true);
  });

  it('fails a missing path for exists and reports every failing precondition', () => {
    const journal = createJournal();
    const gate = createValidationGate({ journal });
    const decision = gate.evaluate(
      validProposal({
        preconditions: [
          { path: 'gold', op: 'gte', value: 50 },
          { path: 'silver', op: 'exists' },
          { path: 'bronze', op: 'gte', value: 1 },
        ],
      }),
      gameState({ gold: 10 }),
    );
    expect(decision.reasons).toEqual([
      'preconditions[0] failed: expected gold gte 50, got 10',
      'preconditions[1] failed: path "silver" is missing from state',
      'preconditions[2] failed: path "bronze" is missing from state',
    ]);
  });
});

describe('effect applicability (game legality)', () => {
  it('rejects add to a missing path, naming the effect and the path', () => {
    const journal = createJournal();
    const gate = createValidationGate({ journal });
    const decision = gate.evaluate(
      validProposal({ preconditions: [], effects: [{ path: 'silver', op: 'add', value: 5 }] }),
      gameState(),
    );
    expect(decision.accepted).toBe(false);
    expect(decision.reasons).toEqual([
      'effects[0] cannot apply: path "silver" is missing from state',
    ]);
    const [event] = decisions(journal);
    expect(event.type).toBe(CONTENT_REJECTED);
  });

  it('rejects add to a non-number, naming the effect', () => {
    const journal = createJournal();
    const gate = createValidationGate({ journal });
    const decision = gate.evaluate(
      validProposal({ preconditions: [], effects: [{ path: 'location', op: 'add', value: 5 }] }),
      gameState(),
    );
    expect(decision.accepted).toBe(false);
    expect(decision.reasons).toEqual([
      'effects[0] cannot apply: path "location" is not a number',
    ]);
  });

  it('accepts set into absent intermediates', () => {
    const journal = createJournal();
    const gate = createValidationGate({ journal });
    const decision = gate.evaluate(
      validProposal({ preconditions: [], effects: [{ path: 'quest.stage', op: 'set', value: 2 }] }),
      gameState(),
    );
    expect(decision.accepted).toBe(true);
    const [event] = decisions(journal);
    expect(event.type).toBe(CONTENT_ACCEPTED);
  });

  it('rejects set across a non-object intermediate, naming the effect', () => {
    const journal = createJournal();
    const gate = createValidationGate({ journal });
    const decision = gate.evaluate(
      validProposal({
        preconditions: [],
        effects: [{ path: 'location.district', op: 'set', value: 'harbor' }],
      }),
      gameState(),
    );
    expect(decision.accepted).toBe(false);
    expect(decision.reasons).toEqual([
      'effects[0] cannot apply: path "location" is not an object',
    ]);
  });

  it('accumulates inapplicability with other legality failures', () => {
    const journal = createJournal();
    const gate = createValidationGate({ journal });
    const decision = gate.evaluate(
      validProposal({
        preconditions: [{ path: 'gold', op: 'gte', value: 999 }],
        effects: [{ path: 'silver', op: 'add', value: 5 }],
      }),
      gameState({ gold: 25 }),
    );
    expect(decision.accepted).toBe(false);
    expect(decision.reasons).toEqual([
      'preconditions[0] failed: expected gold gte 999, got 25',
      'effects[0] cannot apply: path "silver" is missing from state',
    ]);
  });
});

describe('caps', () => {
  it('rejects over-cap narration, tags, preconditions, and effects', () => {
    const journal = createJournal();
    const gate = createValidationGate({
      journal,
      caps: { maxNarrationLength: 10, maxTags: 1, maxPreconditions: 0, maxEffects: 0 },
    });
    const decision = gate.evaluate(
      validProposal({
        tags: ['a', 'b'],
        preconditions: [{ path: 'gold', op: 'gte', value: 1 }],
        narration: 'This narration is far too long for the cap.',
        effects: [{ path: 'hp', op: 'add', value: 1 }],
      }),
      gameState(),
    );
    expect(decision.accepted).toBe(false);
    expect(decision.reasons).toEqual([
      'narration exceeds cap: 43 chars > 10',
      'tags exceed cap: 2 > 1',
      'preconditions exceed cap: 1 > 0',
      'effects exceed cap: 1 > 0',
    ]);
  });

  it('unset caps constrain nothing', () => {
    const journal = createJournal();
    const gate = createValidationGate({ journal });
    const decision = gate.evaluate(
      validProposal({
        tags: Array.from({ length: 50 }, (_, i) => `tag-${i}`),
        preconditions: Array.from({ length: 50 }, (_, i) => ({
          path: `stat${i}`,
          op: 'missing' as const,
        })),
        narration: 'x'.repeat(10_000),
        effects: Array.from({ length: 50 }, (_, i) => ({
          path: `stat${i}`,
          op: 'set' as const,
          value: i,
        })),
      }),
      gameState(),
    );
    expect(decision.accepted).toBe(true);
  });

  it('accumulates cap and legality violations into one rejection', () => {
    const journal = createJournal();
    const gate = createValidationGate({ journal, caps: { maxTags: 1 } });
    const decision = gate.evaluate(
      validProposal({ tags: ['a', 'b'], preconditions: [{ path: 'gold', op: 'gte', value: 999 }] }),
      gameState({ gold: 1 }),
    );
    expect(decision.reasons).toEqual([
      'tags exceed cap: 2 > 1',
      'preconditions[0] failed: expected gold gte 999, got 1',
    ]);
  });
});

describe('read-only evaluation and determinism', () => {
  it('never mutates the state, even with effects pending', () => {
    const journal = createJournal();
    const gate = createValidationGate({ journal });
    const state = gameState();
    const before = structuredClone(state);
    gate.evaluate(validProposal({ effects: [{ path: 'hp', op: 'add', value: -10 }] }), state);
    expect(deepEqual(state, before)).toBe(true);
    expect(state.hp).toBe(10);
  });

  it('produces identical decisions and reasons on repeated evaluation', () => {
    const journal = createJournal();
    const gate = createValidationGate({ journal, caps: { maxTags: 1 } });
    const proposal = validProposal({ tags: ['a', 'b'] });
    const first: GateDecision = gate.evaluate(proposal, gameState());
    const second: GateDecision = gate.evaluate(proposal, gameState());
    expect(first.accepted).toBe(second.accepted);
    expect(first.reasons).toEqual(second.reasons);
    // Each evaluation is its own decision fact.
    expect(journal.events).toHaveLength(2);
  });
});

describe('error boundary', () => {
  it('rejects invalid caps at construction with INVALID_CONFIG', () => {
    const journal = createJournal();
    for (const caps of [
      { maxTags: -1 },
      { maxTags: 1.5 },
      { maxNarrationLength: Number.NaN },
      { maxEffects: 'many' as unknown as number },
    ]) {
      const error = captureGateError(() => createValidationGate({ journal, caps }));
      expect(error.code).toBe('INVALID_CONFIG');
      expect(error.message).toContain('cap');
    }
  });

  it('rejects a non-journal config with INVALID_CONFIG', () => {
    const error = captureGateError(() =>
      createValidationGate({ journal: {} as Journal }),
    );
    expect(error.code).toBe('INVALID_CONFIG');
  });

  it('fails evaluation on non-object state with INVALID_STATE, journaling nothing', () => {
    const journal = createJournal();
    const gate = createValidationGate({ journal });
    for (const state of [null, 42, 'state', [{}], true]) {
      const error = captureGateError(() =>
        gate.evaluate(validProposal(), state as unknown as JsonObject),
      );
      expect(error.code).toBe('INVALID_STATE');
    }
    expect(journal.events).toHaveLength(0);
  });

  it('never throws on any proposal value when state is valid', () => {
    const journal = createJournal();
    const gate = createValidationGate({ journal });
    const garbage: unknown[] = [
      undefined,
      Symbol('x'),
      { tags: ['ok'], narration: 'x', preconditions: 'nope', effects: undefined },
      Object.assign(Object.create(null), { tags: ['ok'], narration: 'x' }),
    ];
    for (const value of garbage) {
      expect(() => gate.evaluate(value, gameState())).not.toThrow();
      expect(gate.evaluate(value, gameState()).accepted).toBe(false);
    }
  });
});

describe('request labels', () => {
  it('records the request label with accepted and rejected decisions', () => {
    const journal = createJournal();
    const gate = createValidationGate({ journal });
    gate.evaluate(validProposal(), gameState(), { request: 'buy round' });
    gate.evaluate(validProposal(), gameState({ gold: 1 }), { request: 'buy round' });
    const events = decisions(journal);
    expect(events[0]!.payload.request).toBe('buy round');
    expect(events[1]!.payload.request).toBe('buy round');
  });

  it('omits the request field when none is supplied', () => {
    const journal = createJournal();
    const gate = createValidationGate({ journal });
    gate.evaluate(validProposal(), gameState(), {} as GateEvaluateOptions);
    const events = decisions(journal);
    expect('request' in events[0]!.payload).toBe(false);
  });
});
