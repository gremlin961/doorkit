/**
 * Tests for the turn loop: declared order, the proposal pipeline (source →
 * gate → apply), retries and skips, state threading without mutation,
 * typed errors, and replay consistency — folding the journal reproduces
 * live play exactly. Sources may answer synchronously or with a promise;
 * the loop awaits either.
 */
import { describe, expect, it } from 'vitest';
import {
  CONTENT_ACCEPTED,
  CONTENT_REJECTED,
  STATE_DELTA,
  coreEventTypeDefinitions,
  createEventTypeRegistry,
  createJournal,
  reMaterialize,
} from '../journal/index.js';
import type { EventReducer, Journal, JsonObject } from '../journal/index.js';
import { createValidationGate } from '../gate/index.js';
import { applyDeltaEvent } from './events.js';
import {
  TURN_PHASE_COMPLETED,
  TURN_PHASE_SKIPPED,
  TURN_STARTED,
  turnEventDefinitions,
} from './events.js';
import { createTurnLoop } from './loop.js';
import { TurnLoopError } from './errors.js';
import type { ProposalRequest } from './types.js';

function captureLoopError(fn: () => unknown): TurnLoopError {
  try {
    fn();
  } catch (error) {
    if (error instanceof TurnLoopError) {
      return error;
    }
    throw error;
  }
  throw new Error('expected the call to throw TurnLoopError');
}

/** Awaits a promise, expecting rejection with TurnLoopError; returns that error. */
async function captureTurnRejection(promise: Promise<unknown>): Promise<TurnLoopError> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof TurnLoopError) {
      return error;
    }
    throw error;
  }
  throw new Error('expected the promise to reject with TurnLoopError');
}

/** A journal with the core and turn event types registered. */
function createGameJournal(): Journal {
  return createJournal(
    createEventTypeRegistry([...coreEventTypeDefinitions, ...turnEventDefinitions]),
  );
}

const initialState: JsonObject = { gold: 100, hp: 10 };

/** A source that always returns this valid proposal. */
function constantSource(proposal: unknown) {
  return () => proposal;
}

const buyRound = {
  tags: ['tavern'],
  preconditions: [{ path: 'gold', op: 'gte', value: 50 }],
  narration: 'You buy the room a round; the bard owes you a song.',
  effects: [{ path: 'gold', op: 'add', value: -50 }],
};

describe('declared structure', () => {
  /** A proposal with no preconditions or effects: always accepted first try. */
  const quietMoment = {
    tags: ['note'],
    preconditions: [],
    narration: 'A quiet moment passes.',
    effects: [],
  };

  it('runs phases in declared order and journals the structure', async () => {
    const journal = createGameJournal();
    const loop = createTurnLoop({ journal, gate: createValidationGate({ journal }) });
    const requested: string[] = [];
    const result = await loop.runTurn({
      turn: 3,
      phases: ['setup', 'action', 'closing'],
      state: initialState,
      source: (request: ProposalRequest) => {
        requested.push(request.phase);
        return quietMoment;
      },
    });

    expect(requested).toEqual(['setup', 'action', 'closing']);
    expect(result.phases.map((outcome) => outcome.phase)).toEqual(['setup', 'action', 'closing']);

    const [started] = journal.events;
    expect(started.type).toBe(TURN_STARTED);
    expect(started.payload).toEqual({ turn: 3, phases: ['setup', 'action', 'closing'] });
  });

  it('the source cannot alter the structure: every declared phase runs', async () => {
    const journal = createGameJournal();
    const loop = createTurnLoop({ journal, gate: createValidationGate({ journal }) });
    const result = await loop.runTurn({
      turn: 1,
      phases: ['a', 'b'],
      state: initialState,
      source: () => null, // declines everything
    });
    expect(result.phases.map((outcome) => outcome.status)).toEqual(['skipped', 'skipped']);
  });
});

describe('the proposal pipeline', () => {
  it('applies accepted effects, journals the delta and completion, and threads state', async () => {
    const journal = createGameJournal();
    const loop = createTurnLoop({ journal, gate: createValidationGate({ journal }) });
    const result = await loop.runTurn({
      turn: 1,
      phases: ['spend', 'reward'],
      state: initialState,
      source: (request: ProposalRequest) =>
        request.phase === 'spend'
          ? buyRound
          : {
              tags: ['tavern'],
              // Sees the state AFTER the spend phase applied its effects.
              preconditions: [{ path: 'gold', op: 'eq', value: 50 }],
              narration: 'A patron tips you generously.',
              effects: [{ path: 'gold', op: 'add', value: 25 }],
            },
    });

    expect(result.state).toEqual({ gold: 75, hp: 10 });
    expect(result.phases.every((outcome) => outcome.status === 'completed')).toBe(true);
    expect(result.phases[0]!.proposal).toEqual(buyRound);

    const types = journal.events.map((event) => event.type);
    expect(types).toEqual([
      TURN_STARTED,
      CONTENT_ACCEPTED,
      STATE_DELTA,
      TURN_PHASE_COMPLETED,
      CONTENT_ACCEPTED,
      STATE_DELTA,
      TURN_PHASE_COMPLETED,
    ]);
    const [firstDelta, secondDelta] = journal.events.filter((e) => e.type === STATE_DELTA);
    expect(firstDelta.payload).toEqual({
      turn: 1,
      phase: 'spend',
      changes: [{ path: 'gold', op: 'add', value: -50 }],
    });
    expect(secondDelta.payload).toEqual({
      turn: 1,
      phase: 'reward',
      changes: [{ path: 'gold', op: 'add', value: 25 }],
    });
  });

  it('retries rejected proposals and records every rejection', async () => {
    const journal = createGameJournal();
    const loop = createTurnLoop({ journal, gate: createValidationGate({ journal }) });
    let attempt = 0;
    const result = await loop.runTurn({
      turn: 1,
      phases: ['action'],
      state: initialState,
      source: () => {
        attempt++;
        return attempt < 3
          ? { ...buyRound, preconditions: [{ path: 'gold', op: 'gte', value: 999 }] }
          : buyRound;
      },
    });

    expect(attempt).toBe(3);
    expect(result.phases[0]).toMatchObject({ status: 'completed', attempts: 3 });
    const rejections = journal.events.filter((event) => event.type === CONTENT_REJECTED);
    expect(rejections).toHaveLength(2);
    expect(journal.events.filter((event) => event.type === STATE_DELTA)).toHaveLength(1);
  });

  it('passes the previous attempts reasons to the source on retry', async () => {
    const journal = createGameJournal();
    const loop = createTurnLoop({ journal, gate: createValidationGate({ journal }) });
    const seen: (readonly string[] | undefined)[] = [];
    await loop.runTurn({
      turn: 1,
      phases: ['action'],
      state: initialState,
      source: (request: ProposalRequest) => {
        seen.push(request.previousReasons);
        return null;
      },
    });
    expect(seen).toEqual([undefined, ['source returned no proposal'], ['source returned no proposal']]);
  });

  it('skips a phase after exhausting attempts and continues the turn', async () => {
    const journal = createGameJournal();
    const loop = createTurnLoop({ journal, gate: createValidationGate({ journal }) });
    const result = await loop.runTurn({
      turn: 2,
      phases: ['doomed', 'fine'],
      state: initialState,
      source: (request: ProposalRequest) =>
        request.phase === 'doomed'
          ? { ...buyRound, preconditions: [{ path: 'gold', op: 'gte', value: 999 }] }
          : buyRound,
    });

    expect(result.phases[0]).toMatchObject({ status: 'skipped', attempts: 3 });
    expect(result.phases[0]!.reasons).toEqual([
      'preconditions[0] failed: expected gold gte 999, got 100',
    ]);
    expect(result.phases[1]).toMatchObject({ status: 'completed', attempts: 1 });

    const [skipped] = journal.events.filter((event) => event.type === TURN_PHASE_SKIPPED);
    expect(skipped.payload).toEqual({
      turn: 2,
      phase: 'doomed',
      attempts: 3,
      reasons: ['preconditions[0] failed: expected gold gte 999, got 100'],
    });
    // The turn continued: the fine phase's delta is journaled after the skip.
    const types = journal.events.map((event) => event.type);
    expect(types.indexOf(TURN_PHASE_SKIPPED)).toBeLessThan(types.lastIndexOf(STATE_DELTA));
  });

  it('honors a configured maxAttempts', async () => {
    const journal = createGameJournal();
    const loop = createTurnLoop({
      journal,
      gate: createValidationGate({ journal }),
      maxAttempts: 1,
    });
    const result = await loop.runTurn({
      turn: 1,
      phases: ['action'],
      state: initialState,
      source: () => null,
    });
    expect(result.phases[0]).toMatchObject({ status: 'skipped', attempts: 1 });
  });

  it('awaits an async source and evaluates the resolved candidate', async () => {
    const journal = createGameJournal();
    const loop = createTurnLoop({ journal, gate: createValidationGate({ journal }) });
    const result = await loop.runTurn({
      turn: 1,
      phases: ['action'],
      state: initialState,
      source: () => Promise.resolve(buyRound),
    });
    expect(result.phases[0]).toMatchObject({ status: 'completed', attempts: 1 });
    expect(result.phases[0]!.proposal).toEqual(buyRound);
    expect(journal.events.filter((event) => event.type === STATE_DELTA)).toHaveLength(1);
  });

  it('an async decline consumes an attempt and skips after exhaustion', async () => {
    const journal = createGameJournal();
    const loop = createTurnLoop({ journal, gate: createValidationGate({ journal }) });
    const result = await loop.runTurn({
      turn: 1,
      phases: ['action'],
      state: initialState,
      source: () => Promise.resolve(null),
    });
    expect(result.phases[0]).toMatchObject({
      status: 'skipped',
      attempts: 3,
      reasons: ['source returned no proposal'],
    });
  });

  it('a synchronous source is unchanged by async support', async () => {
    const journal = createGameJournal();
    const loop = createTurnLoop({ journal, gate: createValidationGate({ journal }) });
    const result = await loop.runTurn({
      turn: 1,
      phases: ['action'],
      state: initialState,
      source: constantSource(buyRound),
    });
    expect(result.phases[0]).toMatchObject({ status: 'completed', attempts: 1 });
  });

  it('a rejecting source propagates its rejection', async () => {
    const journal = createGameJournal();
    const loop = createTurnLoop({ journal, gate: createValidationGate({ journal }) });
    const boom = new Error('source exploded');
    await expect(
      loop.runTurn({
        turn: 1,
        phases: ['action'],
        state: initialState,
        source: () => Promise.reject(boom),
      }),
    ).rejects.toBe(boom);
  });
});

describe('state threading without mutation', () => {
  it('never mutates the state of the caller', async () => {
    const journal = createGameJournal();
    const loop = createTurnLoop({ journal, gate: createValidationGate({ journal }) });
    const before = structuredClone(initialState);
    await loop.runTurn({ turn: 1, phases: ['action'], state: initialState, source: constantSource(buyRound) });
    expect(initialState).toEqual(before);
  });

  it('a skipped phase leaves state unchanged for later phases', async () => {
    const journal = createGameJournal();
    const loop = createTurnLoop({ journal, gate: createValidationGate({ journal }) });
    const result = await loop.runTurn({
      turn: 1,
      phases: ['doomed', 'check'],
      state: initialState,
      source: (request: ProposalRequest) =>
        request.phase === 'doomed'
          ? { ...buyRound, preconditions: [{ path: 'gold', op: 'gte', value: 999 }] }
          : {
              tags: ['check'],
              preconditions: [{ path: 'gold', op: 'eq', value: 100 }],
              narration: 'Gold is untouched.',
              effects: [],
            },
    });
    expect(result.phases[1]!.status).toBe('completed');
  });
});

describe('replay consistency', () => {
  it('folding the journaled deltas re-materializes the live result', async () => {
    const journal = createGameJournal();
    const loop = createTurnLoop({ journal, gate: createValidationGate({ journal }) });
    const result = await loop.runTurn({
      turn: 4,
      phases: ['spend', 'reward', 'bonus'],
      state: initialState,
      source: (request: ProposalRequest) =>
        request.phase === 'spend'
          ? buyRound
          : request.phase === 'reward'
            ? {
                tags: ['tavern'],
                preconditions: [{ path: 'gold', op: 'eq', value: 50 }],
                narration: 'A patron tips you generously.',
                effects: [
                  { path: 'gold', op: 'add', value: 25 },
                  { path: 'quest.stage', op: 'set', value: 2 },
                ],
              }
            : {
                tags: ['bonus'],
                preconditions: [{ path: 'quest.stage', op: 'eq', value: 2 }],
                narration: 'Your reputation precedes you.',
                effects: [{ path: 'renown', op: 'set', value: 1 }],
              },
    });

    // Replay: fold only the state.delta events from the initial state.
    let replayed: JsonObject = initialState;
    for (const event of journal.events) {
      replayed = applyDeltaEvent(replayed, event);
    }
    expect(replayed).toEqual(result.state);
  });

  it('reMaterialize with a composed reducer equals the live result', async () => {
    const journal = createGameJournal();
    const loop = createTurnLoop({ journal, gate: createValidationGate({ journal }) });
    const result = await loop.runTurn({
      turn: 1,
      phases: ['spend'],
      state: initialState,
      source: constantSource(buyRound),
    });

    // A game's reducer: apply deltas, count turns from turn events.
    const gameReducer: EventReducer<JsonObject> = (state, event) => {
      const afterDelta = applyDeltaEvent(state, event);
      if (event.type === TURN_STARTED) {
        const { turn } = event.payload as { turn: number };
        return { ...afterDelta, turn };
      }
      return afterDelta;
    };
    const replayed = reMaterialize(journal, gameReducer, initialState);
    expect(replayed).toEqual({ ...result.state, turn: 1 });
  });
});

describe('error boundary', () => {
  it('rejects invalid configuration at construction with INVALID_CONFIG', () => {
    const journal = createGameJournal();
    const gate = createValidationGate({ journal });
    for (const config of [
      { journal: {} as Journal, gate },
      { journal, gate: {} as typeof gate },
      { journal, gate, maxAttempts: 0 },
      { journal, gate, maxAttempts: 1.5 },
    ]) {
      expect(captureLoopError(() => createTurnLoop(config)).code).toBe('INVALID_CONFIG');
    }
  });

  it('rejects invalid turn requests before journaling anything', async () => {
    const journal = createGameJournal();
    const loop = createTurnLoop({ journal, gate: createValidationGate({ journal }) });
    const source = constantSource(buyRound);
    const cases: [Promise<unknown>, TurnLoopError['code']][] = [
      [loop.runTurn({ turn: 0, phases: ['a'], state: initialState, source }), 'INVALID_TURN'],
      [loop.runTurn({ turn: 1.5, phases: ['a'], state: initialState, source }), 'INVALID_TURN'],
      [loop.runTurn({ turn: 1, phases: [], state: initialState, source }), 'INVALID_PHASES'],
      [loop.runTurn({ turn: 1, phases: [''], state: initialState, source }), 'INVALID_PHASES'],
      [loop.runTurn({ turn: 1, phases: 'a' as unknown as string[], state: initialState, source }), 'INVALID_PHASES'],
      [loop.runTurn({ turn: 1, phases: ['a'], state: null as unknown as JsonObject, source }), 'INVALID_STATE'],
      [loop.runTurn({ turn: 1, phases: ['a'], state: 42 as unknown as JsonObject, source }), 'INVALID_STATE'],
    ];
    for (const [promise, code] of cases) {
      expect((await captureTurnRejection(promise)).code).toBe(code);
    }
    expect(journal.events).toHaveLength(0);
  });
});
