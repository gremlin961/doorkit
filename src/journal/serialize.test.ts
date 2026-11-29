import { describe, expect, it } from 'vitest';
import { createJournal, reMaterialize } from './journal.js';
import { DICE_ROLLED, STATE_DELTA } from './registry.js';
import {
  JOURNAL_FORMAT,
  JOURNAL_VERSION,
  deserialize,
  serialize,
} from './serialize.js';
import {
  buildSessionJournal,
  captureJournalError,
  initialSessionState,
  sessionReducer,
} from './test-support.js';

describe('serialize / deserialize round trip', () => {
  it('preserves events exactly and folds to the same state', () => {
    const journal = buildSessionJournal();
    const copy = deserialize(serialize(journal));
    expect(copy.events).toEqual(journal.events);
    expect(reMaterialize(copy, sessionReducer, initialSessionState)).toEqual(
      reMaterialize(journal, sessionReducer, initialSessionState),
    );
  });

  it('writes a versioned, pretty-printed document', () => {
    const journal = createJournal();
    journal.append(STATE_DELTA, { hp: -1 });
    const json = serialize(journal);
    expect(json.startsWith('{\n  "format": "doorkit-journal"')).toBe(true);
    expect(json).toContain('"version": 1');
  });

  it('lets the loaded journal continue appending with correct sequence numbers', () => {
    const journal = buildSessionJournal();
    const copy = deserialize(serialize(journal));
    const event = copy.append(STATE_DELTA, { hp: 1, cause: 'heal' });
    expect(event.seq).toBe(journal.events.length + 1);
  });
});

describe('deserialize rejects corrupt documents', () => {
  it('rejects invalid JSON', () => {
    const error = captureJournalError(() => deserialize('{not json'));
    expect(error.code).toBe('BAD_DOCUMENT');
  });

  it('rejects non-object documents', () => {
    const error = captureJournalError(() => deserialize('[]'));
    expect(error.code).toBe('BAD_DOCUMENT');
  });

  it('rejects a wrong format marker', () => {
    const json = JSON.stringify({ format: 'other-journal', version: 1, events: [] });
    const error = captureJournalError(() => deserialize(json));
    expect(error.code).toBe('BAD_DOCUMENT');
    expect(error.message).toContain('other-journal');
  });

  it('rejects a missing version', () => {
    const json = JSON.stringify({ format: JOURNAL_FORMAT, events: [] });
    const error = captureJournalError(() => deserialize(json));
    expect(error.code).toBe('BAD_DOCUMENT');
  });

  it('rejects an unsupported version', () => {
    const json = JSON.stringify({ format: JOURNAL_FORMAT, version: JOURNAL_VERSION + 1, events: [] });
    const error = captureJournalError(() => deserialize(json));
    expect(error.code).toBe('UNSUPPORTED_VERSION');
    expect(error.message).toContain('version 2');
  });

  it('rejects non-array events', () => {
    const json = JSON.stringify({ format: JOURNAL_FORMAT, version: 1, events: {} });
    const error = captureJournalError(() => deserialize(json));
    expect(error.code).toBe('BAD_DOCUMENT');
  });

  it('rejects a non-object event', () => {
    const json = JSON.stringify({ format: JOURNAL_FORMAT, version: 1, events: [1] });
    const error = captureJournalError(() => deserialize(json));
    expect(error.code).toBe('BAD_DOCUMENT');
  });

  it('rejects a non-string event type', () => {
    const json = JSON.stringify({
      format: JOURNAL_FORMAT,
      version: 1,
      events: [{ seq: 1, type: 5, payload: {} }],
    });
    const error = captureJournalError(() => deserialize(json));
    expect(error.code).toBe('BAD_DOCUMENT');
  });

  it('rejects a missing sequence number', () => {
    const json = JSON.stringify({
      format: JOURNAL_FORMAT,
      version: 1,
      events: [{ type: STATE_DELTA, payload: {} }],
    });
    const error = captureJournalError(() => deserialize(json));
    expect(error.code).toBe('INVALID_SEQUENCE');
  });

  it('rejects a gap in sequence numbers', () => {
    const json = JSON.stringify({
      format: JOURNAL_FORMAT,
      version: 1,
      events: [{ seq: 2, type: STATE_DELTA, payload: {} }],
    });
    const error = captureJournalError(() => deserialize(json));
    expect(error.code).toBe('INVALID_SEQUENCE');
    expect(error.message).toContain('expected 1');
  });

  it('rejects duplicate sequence numbers', () => {
    const json = JSON.stringify({
      format: JOURNAL_FORMAT,
      version: 1,
      events: [
        { seq: 1, type: STATE_DELTA, payload: {} },
        { seq: 1, type: STATE_DELTA, payload: {} },
      ],
    });
    const error = captureJournalError(() => deserialize(json));
    expect(error.code).toBe('INVALID_SEQUENCE');
  });

  it('rejects an unregistered event type', () => {
    const json = JSON.stringify({
      format: JOURNAL_FORMAT,
      version: 1,
      events: [{ seq: 1, type: 'ghost.event', payload: {} }],
    });
    const error = captureJournalError(() => deserialize(json));
    expect(error.code).toBe('UNKNOWN_EVENT_TYPE');
    expect(error.message).toContain('ghost.event');
  });

  it('rejects a payload failing the registered validator', () => {
    const json = JSON.stringify({
      format: JOURNAL_FORMAT,
      version: 1,
      events: [{ seq: 1, type: DICE_ROLLED, payload: { rolls: [] } }],
    });
    const error = captureJournalError(() => deserialize(json));
    expect(error.code).toBe('INVALID_PAYLOAD');
  });

  it('rejects a payload that parses to a non-JSON-compatible value', () => {
    // 1e999 is valid JSON but parses to Infinity — not JSON-compatible.
    const json =
      '{"format":"doorkit-journal","version":1,"events":' +
      '[{"seq":1,"type":"state.delta","payload":{"n":1e999}}]}';
    const error = captureJournalError(() => deserialize(json));
    expect(error.code).toBe('INVALID_PAYLOAD');
    expect(error.message).toContain('JSON-compatible');
  });
});
