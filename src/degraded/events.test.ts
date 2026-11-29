/**
 * Tests for degraded-mode event definitions (registry validators) and the
 * tolerant status fold (`applyDegradedEvent`).
 */
import { describe, expect, it } from 'vitest';
import { createEventTypeRegistry } from '../journal/index.js';
import type { JournalEvent } from '../journal/index.js';
import {
  DEGRADED_ENTERED,
  DEGRADED_EXITED,
  NORMAL_STATUS,
  applyDegradedEvent,
  degradedEventDefinitions,
} from './events.js';

function event(type: string, payload: unknown): JournalEvent {
  return { seq: 1, type, payload: payload as JournalEvent['payload'] };
}

describe('degraded event validators', () => {
  const registry = createEventTypeRegistry(degradedEventDefinitions);

  it('registers both degraded event types', () => {
    expect(registry.has(DEGRADED_ENTERED)).toBe(true);
    expect(registry.has(DEGRADED_EXITED)).toBe(true);
  });

  it('accepts well-formed payloads', () => {
    expect(registry.get(DEGRADED_ENTERED)!.validate({ trigger: 'llm_down' })).toEqual({ ok: true });
    expect(
      registry.get(DEGRADED_ENTERED)!.validate({ trigger: 'llm_down', detail: 'endpoint unreachable' }),
    ).toEqual({ ok: true });
    expect(registry.get(DEGRADED_EXITED)!.validate({})).toEqual({ ok: true });
  });

  it('rejects malformed payloads with precise reasons', () => {
    const entered = registry.get(DEGRADED_ENTERED)!;
    for (const payload of [
      null,
      'x',
      {},
      { trigger: '' },
      { trigger: 5 },
      { trigger: 'x', detail: '' },
      { trigger: 'x', detail: 5 },
    ]) {
      const result = entered.validate(payload);
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.reason.length).toBeGreaterThan(0);
      }
    }
    const exited = registry.get(DEGRADED_EXITED)!;
    for (const payload of [null, 'x', 5, []]) {
      expect(exited.validate(payload).ok).toBe(false);
    }
  });
});

describe('applyDegradedEvent', () => {
  it('folds entered events into a degraded status', () => {
    const after = applyDegradedEvent(
      NORMAL_STATUS,
      event(DEGRADED_ENTERED, { trigger: 'llm_down', detail: 'endpoint unreachable' }),
    );
    expect(after).toEqual({ degraded: true, trigger: 'llm_down', detail: 'endpoint unreachable' });
  });

  it('folds entered events without detail to a detail-free status', () => {
    const after = applyDegradedEvent(NORMAL_STATUS, event(DEGRADED_ENTERED, { trigger: 'three_strikes' }));
    expect(after).toEqual({ degraded: true, trigger: 'three_strikes' });
  });

  it('folds exited events back to normal', () => {
    const degraded = applyDegradedEvent(NORMAL_STATUS, event(DEGRADED_ENTERED, { trigger: 'llm_down' }));
    expect(applyDegradedEvent(degraded, event(DEGRADED_EXITED, {}))).toEqual({ degraded: false });
  });

  it('keeps the latest trigger when degraded reports accumulate', () => {
    let status = applyDegradedEvent(NORMAL_STATUS, event(DEGRADED_ENTERED, { trigger: 'llm_down' }));
    status = applyDegradedEvent(status, event(DEGRADED_ENTERED, {
      trigger: 'budget_exhausted',
      detail: 'daily tokens spent',
    }));
    expect(status).toEqual({ degraded: true, trigger: 'budget_exhausted', detail: 'daily tokens spent' });
  });

  it('ignores events of other types', () => {
    const status = { degraded: true, trigger: 'llm_down' };
    expect(applyDegradedEvent(status, event('dice.rolled', { rolls: [6] }))).toEqual(status);
    expect(applyDegradedEvent(status, event('turn.started', { turn: 1, phases: ['a'] }))).toEqual(status);
  });

  it('tolerates malformed payloads', () => {
    const status = { degraded: true, trigger: 'llm_down' };
    expect(applyDegradedEvent(status, event(DEGRADED_ENTERED, 'garbage'))).toEqual(status);
    expect(applyDegradedEvent(status, event(DEGRADED_ENTERED, {}))).toEqual(status);
    expect(applyDegradedEvent(status, event(DEGRADED_ENTERED, { trigger: 'x', detail: 5 }))).toEqual(status);
    expect(applyDegradedEvent(status, event(DEGRADED_EXITED, 'garbage'))).toEqual(status);
  });

  it('never mutates the input status', () => {
    applyDegradedEvent(NORMAL_STATUS, event(DEGRADED_ENTERED, { trigger: 'llm_down' }));
    expect(NORMAL_STATUS).toEqual({ degraded: false });
  });
});
