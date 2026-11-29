import { describe, expect, it } from 'vitest';
import {
  CONTENT_ACCEPTED,
  CONTENT_REJECTED,
  DICE_ROLLED,
  STATE_DELTA,
  createDefaultEventTypeRegistry,
  createEventTypeRegistry,
  isJsonCompatible,
} from './registry.js';
import { captureJournalError } from './test-support.js';
import type { EventTypeDefinition } from './types.js';

function objectWithSymbolKey(): object {
  const value: Record<PropertyKey, unknown> = {};
  value[Symbol('k')] = 1;
  return value;
}

describe('JSON-compatibility gate', () => {
  const compatibleValues: [string, unknown][] = [
    ['a string', 'hello'],
    ['a finite number', 42],
    ['a boolean', false],
    ['null', null],
    ['an array', [1, 'two', true, null]],
    ['a plain object', { a: 1, b: [2, { c: 'three' }] }],
    ['empty structures', { list: [], map: {} }],
  ];

  it.each(compatibleValues)('accepts %s', (_label, value) => {
    expect(isJsonCompatible(value)).toBe(true);
  });

  const incompatibleValues: [string, unknown][] = [
    ['undefined', undefined],
    ['a function', () => undefined],
    ['a symbol', Symbol('nope')],
    ['a bigint', 1n],
    ['NaN', Number.NaN],
    ['Infinity', Number.POSITIVE_INFINITY],
    ['a Date', new Date(0)],
    ['a Map', new Map()],
    ['a Set', new Set()],
    ['an array containing undefined', [1, undefined]],
    ['an object containing a function', { fn: () => undefined }],
    ['an object with a symbol key', objectWithSymbolKey()],
  ];

  it.each(incompatibleValues)('rejects %s', (_label, value) => {
    expect(isJsonCompatible(value)).toBe(false);
  });
});

describe('event type registry', () => {
  const customType: EventTypeDefinition = {
    type: 'game.custom',
    validate: (payload) =>
      typeof payload === 'string'
        ? { ok: true }
        : { ok: false, reason: 'must be a string' },
  };

  it('registers and looks up event types', () => {
    const registry = createEventTypeRegistry([customType]);
    expect(registry.has('game.custom')).toBe(true);
    expect(registry.get('game.custom')).toBe(customType);
    expect(registry.has('game.other')).toBe(false);
    expect(registry.types).toEqual(['game.custom']);
  });

  it('rejects duplicate registration', () => {
    const registry = createEventTypeRegistry([customType]);
    const error = captureJournalError(() => registry.register(customType));
    expect(error.code).toBe('DUPLICATE_EVENT_TYPE');
    expect(error.message).toContain('game.custom');
  });

  it('starts empty when created without definitions', () => {
    const registry = createEventTypeRegistry();
    expect(registry.types).toEqual([]);
    expect(registry.has(STATE_DELTA)).toBe(false);
  });
});

describe('built-in resolved-fact event types', () => {
  const registry = createDefaultEventTypeRegistry();

  it('registers the four core categories', () => {
    expect(registry.types).toEqual([
      STATE_DELTA,
      DICE_ROLLED,
      CONTENT_ACCEPTED,
      CONTENT_REJECTED,
    ]);
  });

  it('state.delta accepts any JSON object payload', () => {
    expect(registry.get(STATE_DELTA)?.validate({ hp: -1, tags: ['combat'] })).toEqual({
      ok: true,
    });
  });

  it('state.delta rejects non-object payloads', () => {
    expect(registry.get(STATE_DELTA)?.validate([1, 2])).toEqual({
      ok: false,
      reason: expect.stringContaining('JSON object'),
    });
    expect(registry.get(STATE_DELTA)?.validate('hp')).toEqual({
      ok: false,
      reason: expect.stringContaining('JSON object'),
    });
  });

  it('dice.rolled accepts non-empty finite rolls', () => {
    expect(registry.get(DICE_ROLLED)?.validate({ rolls: [3, 5] })).toEqual({ ok: true });
  });

  it('dice.rolled rejects empty rolls', () => {
    expect(registry.get(DICE_ROLLED)?.validate({ rolls: [] })).toEqual({
      ok: false,
      reason: expect.stringContaining('non-empty'),
    });
  });

  it('dice.rolled rejects non-number rolls', () => {
    expect(registry.get(DICE_ROLLED)?.validate({ rolls: [3, 'four'] })).toEqual({
      ok: false,
      reason: expect.stringContaining('finite numbers'),
    });
  });

  it('content.accepted requires a proposal object', () => {
    expect(registry.get(CONTENT_ACCEPTED)?.validate({ proposal: { narration: 'Go.' } })).toEqual({
      ok: true,
    });
    expect(registry.get(CONTENT_ACCEPTED)?.validate({})).toEqual({
      ok: false,
      reason: expect.stringContaining('"proposal"'),
    });
  });

  it('content.rejected records a proposal with at least one reason', () => {
    const payload = { proposal: { narration: 'Nope.' }, reasons: ['out of turn'] };
    expect(registry.get(CONTENT_REJECTED)?.validate(payload)).toEqual({ ok: true });
  });

  it('content.rejected rejects an empty reasons list', () => {
    const payload = { proposal: { narration: 'Nope.' }, reasons: [] };
    expect(registry.get(CONTENT_REJECTED)?.validate(payload)).toEqual({
      ok: false,
      reason: expect.stringContaining('non-empty'),
    });
  });

  it('content.rejected rejects non-string reasons', () => {
    const payload = { proposal: {}, reasons: ['valid', 7] };
    expect(registry.get(CONTENT_REJECTED)?.validate(payload)).toEqual({
      ok: false,
      reason: expect.stringContaining('non-empty strings'),
    });
  });
});
