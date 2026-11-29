import { describe, expect, it } from 'vitest';
import { createJournal, fold, reMaterialize } from './journal.js';
import {
  CONTENT_REJECTED,
  DICE_ROLLED,
  STATE_DELTA,
  createEventTypeRegistry,
} from './registry.js';
import {
  buildSessionJournal,
  captureJournalError,
  initialSessionState,
  sessionFixture,
  sessionReducer,
  type SessionState,
} from './test-support.js';
import type { EventReducer } from './types.js';

describe('append', () => {
  it('assigns consecutive sequence numbers in append order', () => {
    const journal = createJournal();
    const first = journal.append(STATE_DELTA, { hp: -1 });
    const second = journal.append(DICE_ROLLED, { rolls: [4] });
    const third = journal.append(CONTENT_REJECTED, {
      proposal: {},
      reasons: ['nope'],
    });
    expect(first.seq).toBe(1);
    expect(second.seq).toBe(2);
    expect(third.seq).toBe(3);
    expect(journal.events.map((event) => event.seq)).toEqual([1, 2, 3]);
  });

  it('records the event with its type and payload', () => {
    const journal = createJournal();
    const payload = { rolls: [2, 4] };
    const event = journal.append(DICE_ROLLED, payload);
    expect(event.type).toBe(DICE_ROLLED);
    expect(event.payload).toEqual(payload);
    expect(journal.events).toEqual([event]);
  });

  it('deep-freezes recorded events', () => {
    const journal = createJournal();
    const event = journal.append(DICE_ROLLED, { rolls: [2, 4] });
    expect(Object.isFrozen(event)).toBe(true);
    const rolls = (event.payload as unknown as { rolls: number[] }).rolls;
    expect(() => rolls.push(9)).toThrow(TypeError);
    expect(() => {
      (event as { seq: number }).seq = 99;
    }).toThrow(TypeError);
  });

  it('snapshots the payload so later caller mutations cannot alter the fact', () => {
    const journal = createJournal();
    const payload = { rolls: [2, 4] };
    const event = journal.append(DICE_ROLLED, payload);
    payload.rolls.push(6);
    expect((event.payload as unknown as { rolls: number[] }).rolls).toEqual([2, 4]);
  });

  it('rejects unknown event types, naming the type', () => {
    const journal = createJournal();
    const error = captureJournalError(() => journal.append('ghost.event', {}));
    expect(error.code).toBe('UNKNOWN_EVENT_TYPE');
    expect(error.message).toContain('ghost.event');
  });

  it('rejects payloads failing the registered validator', () => {
    const journal = createJournal();
    const error = captureJournalError(() => journal.append(DICE_ROLLED, { rolls: [] }));
    expect(error.code).toBe('INVALID_PAYLOAD');
    expect(error.message).toContain('rolls');
  });

  it('rejects non-JSON-compatible payloads', () => {
    const journal = createJournal();
    const error = captureJournalError(() =>
      journal.append(STATE_DELTA, { at: new Date() }),
    );
    expect(error.code).toBe('INVALID_PAYLOAD');
    expect(error.message).toContain('JSON-compatible');
  });

  it('exposes no rewrite path: only append and read-only events', () => {
    const journal = createJournal();
    journal.append(STATE_DELTA, { hp: -1 });
    expect(Object.keys(journal).sort()).toEqual(['append', 'events']);
    const snapshot = [...journal.events];
    journal.append(DICE_ROLLED, { rolls: [1] });
    expect(journal.events.slice(0, 1)).toEqual(snapshot);
  });

  it('uses the provided registry', () => {
    const registry = createEventTypeRegistry();
    registry.register({
      type: 'game.custom',
      validate: (payload) =>
        payload === 'ok' ? { ok: true } : { ok: false, reason: 'must be "ok"' },
    });
    const journal = createJournal(registry);
    expect(journal.append('game.custom', 'ok').type).toBe('game.custom');
    const error = captureJournalError(() => journal.append(STATE_DELTA, {}));
    expect(error.code).toBe('UNKNOWN_EVENT_TYPE');
  });
});

describe('fold and re-materialization', () => {
  it('applies events in ascending sequence order', () => {
    const journal = buildSessionJournal();
    const state = reMaterialize(journal, sessionReducer, initialSessionState);
    expect(state.order).toEqual([
      'delta:1',
      'dice:2',
      'accepted:3',
      'rejected:4',
      'dice:5',
      'delta:6',
    ]);
  });

  it('produces deeply equal states on repeated folds and leaves the journal unchanged', () => {
    const journal = buildSessionJournal();
    const eventsBefore = [...journal.events];
    const first = reMaterialize(journal, sessionReducer, initialSessionState);
    const second = reMaterialize(journal, sessionReducer, initialSessionState);
    expect(second).toEqual(first);
    expect(journal.events).toEqual(eventsBefore);
    expect(journal.events).toHaveLength(eventsBefore.length);
  });

  it('re-materialization equals incremental folding', () => {
    const journal = createJournal();
    let incremental = initialSessionState;
    for (const [type, payload] of sessionFixture) {
      const event = journal.append(type, payload);
      incremental = fold([event], sessionReducer, incremental);
    }
    const fromScratch = reMaterialize(journal, sessionReducer, initialSessionState);
    expect(fromScratch).toEqual(incremental);
  });

  it('consumes only the recorded events and the initial state', () => {
    const journal = buildSessionJournal();
    const recorded = [...journal.events];
    let calls = 0;
    const countingReducer: EventReducer<SessionState> = (state, event) => {
      expect(event).toBe(recorded[calls]);
      calls += 1;
      return sessionReducer(state, event);
    };
    const state = reMaterialize(journal, countingReducer, initialSessionState);
    expect(calls).toBe(recorded.length);
    expect(state).toEqual(reMaterialize(journal, sessionReducer, initialSessionState));
  });
});
