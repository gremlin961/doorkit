/**
 * Tests for the degradation tracker: reported-never-detected triggers,
 * journaled transitions, status initialization from the journal, and the
 * typed error boundary.
 */
import { describe, expect, it } from 'vitest';
import { createEventTypeRegistry, createJournal } from '../journal/index.js';
import type { Journal } from '../journal/index.js';
import { DEGRADED_ENTERED, DEGRADED_EXITED, degradedEventDefinitions } from './events.js';
import { DegradedError } from './errors.js';
import { BUDGET_EXHAUSTED, LLM_DOWN, THREE_STRIKES, createDegradationTracker } from './tracker.js';

function captureDegradedError(fn: () => unknown): DegradedError {
  try {
    fn();
  } catch (error) {
    if (error instanceof DegradedError) {
      return error;
    }
    throw error;
  }
  throw new Error('expected the call to throw DegradedError');
}

/** A journal with the degraded event types registered. */
function createGameJournal(): Journal {
  return createJournal(createEventTypeRegistry(degradedEventDefinitions));
}

describe('construction', () => {
  it('rejects invalid configuration with INVALID_CONFIG', () => {
    for (const config of [
      { journal: {} as Journal },
      { journal: { events: [] } as unknown as Journal },
      { journal: { append: () => null } as unknown as Journal },
    ]) {
      expect(captureDegradedError(() => createDegradationTracker(config)).code).toBe('INVALID_CONFIG');
    }
  });

  it('initializes status from degraded events already in the journal', () => {
    const journal = createGameJournal();
    journal.append(DEGRADED_ENTERED, { trigger: 'llm_down' });
    journal.append(DEGRADED_ENTERED, { trigger: 'budget_exhausted', detail: 'daily tokens spent' });
    const tracker = createDegradationTracker({ journal });
    expect(tracker.status).toEqual({
      degraded: true,
      trigger: 'budget_exhausted',
      detail: 'daily tokens spent',
    });
  });

  it('initializes to normal when the journal records a resume', () => {
    const journal = createGameJournal();
    journal.append(DEGRADED_ENTERED, { trigger: 'llm_down' });
    journal.append(DEGRADED_EXITED, {});
    const tracker = createDegradationTracker({ journal });
    expect(tracker.status).toEqual({ degraded: false });
  });
});

describe('reporting', () => {
  it('reporting a canonical trigger degrades and journals the fact', () => {
    const journal = createGameJournal();
    const tracker = createDegradationTracker({ journal });
    const status = tracker.report(LLM_DOWN, 'endpoint unreachable');
    expect(status).toEqual({ degraded: true, trigger: 'llm_down', detail: 'endpoint unreachable' });
    expect(tracker.status).toEqual(status);
    const [entered] = journal.events;
    expect(entered.type).toBe(DEGRADED_ENTERED);
    expect(entered.payload).toEqual({ trigger: 'llm_down', detail: 'endpoint unreachable' });
  });

  it('omits detail from the fact when not supplied', () => {
    const journal = createGameJournal();
    const tracker = createDegradationTracker({ journal });
    tracker.report(THREE_STRIKES);
    expect(journal.events[0]!.payload).toEqual({ trigger: 'three_strikes' });
    expect(tracker.status).toEqual({ degraded: true, trigger: 'three_strikes' });
  });

  it('records custom triggers verbatim', () => {
    const journal = createGameJournal();
    const tracker = createDegradationTracker({ journal });
    tracker.report('planet_alignment');
    expect(tracker.status).toEqual({ degraded: true, trigger: 'planet_alignment' });
    expect(journal.events[0]!.payload).toEqual({ trigger: 'planet_alignment' });
  });

  it('exposes the canonical trigger constants', () => {
    expect(LLM_DOWN).toBe('llm_down');
    expect(BUDGET_EXHAUSTED).toBe('budget_exhausted');
    expect(THREE_STRIKES).toBe('three_strikes');
  });

  it('reporting while degraded journals another fact and shows the latest trigger', () => {
    const journal = createGameJournal();
    const tracker = createDegradationTracker({ journal });
    tracker.report(LLM_DOWN);
    tracker.report(BUDGET_EXHAUSTED, 'daily tokens spent');
    expect(journal.events.map((event) => event.type)).toEqual([DEGRADED_ENTERED, DEGRADED_ENTERED]);
    expect(tracker.status).toEqual({
      degraded: true,
      trigger: 'budget_exhausted',
      detail: 'daily tokens spent',
    });
  });

  it('statuses are frozen — callers cannot corrupt the tracker', () => {
    const tracker = createDegradationTracker({ journal: createGameJournal() });
    expect(Object.isFrozen(tracker.status)).toBe(true);
    expect(Object.isFrozen(tracker.report(LLM_DOWN))).toBe(true);
  });

  it('rejects invalid triggers and details before journaling', () => {
    const journal = createGameJournal();
    const tracker = createDegradationTracker({ journal });
    const cases: [() => unknown, string][] = [
      [() => tracker.report(''), 'trigger must be a non-empty string'],
      [() => tracker.report(5 as unknown as string), 'trigger must be a non-empty string'],
      [() => tracker.report('x', ''), 'detail must be a non-empty string when supplied'],
      [() => tracker.report('x', 5 as unknown as string), 'detail must be a non-empty string when supplied'],
    ];
    for (const [call, message] of cases) {
      const error = captureDegradedError(call);
      expect(error.code).toBe('INVALID_TRIGGER');
      expect(error.message).toBe(message);
    }
    expect(journal.events).toHaveLength(0);
  });
});

describe('resuming', () => {
  it('journals the exit and returns to normal', () => {
    const journal = createGameJournal();
    const tracker = createDegradationTracker({ journal });
    tracker.report(LLM_DOWN);
    const status = tracker.resume();
    expect(status).toEqual({ degraded: false });
    expect(tracker.status).toEqual({ degraded: false });
    expect(journal.events.map((event) => event.type)).toEqual([DEGRADED_ENTERED, DEGRADED_EXITED]);
    expect(journal.events[1]!.payload).toEqual({});
  });

  it('resuming while normal is a no-op that journals nothing', () => {
    const journal = createGameJournal();
    const tracker = createDegradationTracker({ journal });
    const status = tracker.resume();
    expect(status).toEqual({ degraded: false });
    expect(journal.events).toHaveLength(0);
  });
});
