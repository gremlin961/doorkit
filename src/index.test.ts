import { describe, expect, it } from 'vitest';
import { DOORKIT_VERSION } from './index.js';
import {
  CONTENT_PROPOSAL_SCHEMA_VERSION,
  applyDeltaEvent,
  applyDegradedEvent,
  coreEventTypeDefinitions,
  createDegradationTracker,
  createEventTypeRegistry,
  createJournal,
  createRandomness,
  createTurnLoop,
  createValidationGate,
  DICE_ROLLED,
  degradedEventDefinitions,
  LLM_DOWN,
  reMaterialize,
  turnEventDefinitions,
  validateContentProposal,
} from './index.js';
import type { DegradedStatus, EventReducer, JsonObject } from './index.js';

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

describe('degraded mode (package root export)', () => {
  it('exposes the tracker from the package root and journals transitions', () => {
    const journal = createJournal(
      createEventTypeRegistry([
        ...coreEventTypeDefinitions,
        ...turnEventDefinitions,
        ...degradedEventDefinitions,
      ]),
    );
    const tracker = createDegradationTracker({ journal });
    tracker.report(LLM_DOWN, 'endpoint unreachable');
    expect(tracker.status).toEqual({ degraded: true, trigger: 'llm_down', detail: 'endpoint unreachable' });
    expect(journal.events.map((event) => event.type)).toEqual(['degraded.entered']);
    tracker.resume();
    expect(tracker.status).toEqual({ degraded: false });
    expect(journal.events.map((event) => event.type)).toEqual(['degraded.entered', 'degraded.exited']);
  });

  it('replay composes delta and degraded folds to re-materialize live play', () => {
    const journal = createJournal(
      createEventTypeRegistry([
        ...coreEventTypeDefinitions,
        ...turnEventDefinitions,
        ...degradedEventDefinitions,
      ]),
    );
    const tracker = createDegradationTracker({ journal });
    const loop = createTurnLoop({ journal, gate: createValidationGate({ journal }) });
    const routine = {
      tags: ['fallback'],
      preconditions: [],
      narration: 'The usual routine, without flourish.',
      effects: [{ path: 'gold', op: 'add', value: -10 }],
    };

    // Live play: a normal turn, degradation reported, then a degraded turn
    // on fallback content. The tracker's status is the game's to compose —
    // here the composed reducer below carries it as session state.
    let state: JsonObject = { gold: 100 };
    state = loop.runTurn({ turn: 1, phases: ['action'], state, source: () => routine }).state;
    tracker.report(LLM_DOWN, 'endpoint unreachable');
    state = loop.runTurn({ turn: 2, phases: ['action'], state, source: () => routine }).state;

    // Replay: fold every event through one composed game reducer. The
    // game's session state carries the gold total and the degraded status.
    interface SessionState {
      gold: number;
      degraded: DegradedStatus;
    }
    const reducer: EventReducer<SessionState> = (current, event) => {
      const degraded = applyDegradedEvent(current.degraded, event);
      const goldAfter = applyDeltaEvent({ gold: current.gold }, event);
      return {
        gold: typeof goldAfter.gold === 'number' ? goldAfter.gold : current.gold,
        degraded,
      };
    };
    const replayed = reMaterialize(journal, reducer, { gold: 100, degraded: { degraded: false } });
    expect(replayed.degraded).toEqual(tracker.status);
    expect(replayed.gold).toBe(state.gold);
  });
});
