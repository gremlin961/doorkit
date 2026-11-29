/**
 * Tests for turn event definitions (registry validators) and delta
 * folding (`applyDeltaEvent`).
 */
import { describe, expect, it } from 'vitest';
import { STATE_DELTA, createEventTypeRegistry } from '../journal/index.js';
import type { JournalEvent } from '../journal/index.js';
import { applyDeltaEvent } from './events.js';
import {
  TURN_PHASE_COMPLETED,
  TURN_PHASE_SKIPPED,
  TURN_STARTED,
  turnEventDefinitions,
} from './events.js';

function event(type: string, payload: unknown): JournalEvent {
  return { seq: 1, type, payload: payload as JournalEvent['payload'] };
}

describe('turn event validators', () => {
  const registry = createEventTypeRegistry(turnEventDefinitions);

  it('registers all three turn event types', () => {
    expect(registry.has(TURN_STARTED)).toBe(true);
    expect(registry.has(TURN_PHASE_COMPLETED)).toBe(true);
    expect(registry.has(TURN_PHASE_SKIPPED)).toBe(true);
  });

  it('accepts well-formed payloads', () => {
    expect(registry.get(TURN_STARTED)!.validate({ turn: 1, phases: ['setup', 'action'] })).toEqual({ ok: true });
    expect(registry.get(TURN_PHASE_COMPLETED)!.validate({ turn: 2, phase: 'action', attempts: 3 })).toEqual({ ok: true });
    expect(
      registry.get(TURN_PHASE_SKIPPED)!.validate({
        turn: 2,
        phase: 'action',
        attempts: 3,
        reasons: ['preconditions[0] failed: expected gold gte 50, got 25'],
      }),
    ).toEqual({ ok: true });
  });

  it('rejects malformed payloads with precise reasons', () => {
    const started = registry.get(TURN_STARTED)!;
    for (const payload of [null, 'x', { turn: 0, phases: ['a'] }, { turn: 1.5, phases: ['a'] }, { turn: 1 }, { turn: 1, phases: [] }, { turn: 1, phases: [''] }, { turn: 1, phases: 'a' }]) {
      expect(started.validate(payload).ok).toBe(false);
    }
    const completed = registry.get(TURN_PHASE_COMPLETED)!;
    for (const payload of [{ turn: 1, phase: '', attempts: 1 }, { turn: 1, phase: 'a', attempts: 0 }, { turn: 1, phase: 'a' }]) {
      expect(completed.validate(payload).ok).toBe(false);
    }
    const skipped = registry.get(TURN_PHASE_SKIPPED)!;
    for (const payload of [{ turn: 1, phase: 'a', attempts: 1 }, { turn: 1, phase: 'a', attempts: 1, reasons: [] }, { turn: 1, phase: 'a', attempts: 1, reasons: [''] }]) {
      expect(skipped.validate(payload).ok).toBe(false);
    }
  });
});

describe('applyDeltaEvent', () => {
  it('folds state.delta events with set and add changes', () => {
    const state = { gold: 100, hp: 10 };
    const after = applyDeltaEvent(state, event(STATE_DELTA, {
      turn: 1,
      phase: 'action',
      changes: [
        { path: 'gold', op: 'add', value: -50 },
        { path: 'location', op: 'set', value: 'tavern' },
      ],
    }));
    expect(after).toEqual({ gold: 50, hp: 10, location: 'tavern' });
    expect(state).toEqual({ gold: 100, hp: 10 });
  });

  it('ignores events of other types', () => {
    const state = { gold: 100 };
    expect(applyDeltaEvent(state, event('dice.rolled', { rolls: [6] }))).toEqual(state);
    expect(applyDeltaEvent(state, event('turn.started', { turn: 1, phases: ['a'] }))).toEqual(state);
  });

  it('tolerates foreign and malformed state.delta payloads', () => {
    const state = { gold: 100 };
    // A game's own state.delta with a different shape: no changes field.
    expect(applyDeltaEvent(state, event(STATE_DELTA, { hp: -1, cause: 'goblin hit' }))).toEqual(state);
    // Malformed changes are filtered; well-formed ones still apply.
    const after = applyDeltaEvent(state, event(STATE_DELTA, {
      turn: 1,
      phase: 'x',
      changes: ['junk', { path: 'gold', op: 'multiply', value: 2 }, { path: 'gold', op: 'add', value: 5 }],
    }));
    expect(after).toEqual({ gold: 105 });
  });

  it('skips changes the state cannot apply (agreement with the gate)', () => {
    const state = { gold: 100 };
    const after = applyDeltaEvent(state, event(STATE_DELTA, {
      turn: 1,
      phase: 'x',
      changes: [{ path: 'silver', op: 'add', value: 5 }],
    }));
    expect(after).toEqual(state);
  });
});
