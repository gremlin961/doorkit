/**
 * Versioned JSON serialization for journals (design Decision 7).
 *
 * Document shape: `{ "format": "doorkit-journal", "version": 1,
 * "events": [...] }`, pretty-printed with a 2-space indent. Deserialization
 * validates the format marker, the version, sequence continuity, registered
 * event types, and payload validity, failing with a precise JournalError on
 * any violation.
 */
import { JournalError } from './errors.js';
import { createJournal, type Journal } from './journal.js';
import {
  createDefaultEventTypeRegistry,
  isJsonCompatible,
  isPlainObject,
} from './registry.js';
import type { EventTypeRegistry } from './types.js';

/** Format marker written into every serialized journal document. */
export const JOURNAL_FORMAT = 'doorkit-journal';

/** Current journal document format version. */
export const JOURNAL_VERSION = 1;

/** Serializes a journal to its versioned, pretty-printed JSON document. */
export function serialize(journal: Journal): string {
  return JSON.stringify(
    { format: JOURNAL_FORMAT, version: JOURNAL_VERSION, events: journal.events },
    null,
    2,
  );
}

/**
 * Deserializes a journal from its JSON document. The returned journal is
 * fully validated and ready to append to (sequence numbers continue from
 * the loaded events). Throws JournalError with a code identifying the
 * specific problem on any invalid input.
 */
export function deserialize(
  json: string,
  registry: EventTypeRegistry = createDefaultEventTypeRegistry(),
): Journal {
  let document: unknown;
  try {
    document = JSON.parse(json);
  } catch (cause) {
    throw new JournalError('BAD_DOCUMENT', `invalid JSON: ${(cause as Error).message}`);
  }
  if (!isPlainObject(document)) {
    throw new JournalError('BAD_DOCUMENT', 'journal document must be a JSON object');
  }
  if (document.format !== JOURNAL_FORMAT) {
    throw new JournalError(
      'BAD_DOCUMENT',
      `unrecognized journal format: ${String(document.format)}`,
    );
  }
  const version: unknown = document.version;
  if (typeof version !== 'number' || !Number.isInteger(version)) {
    throw new JournalError('BAD_DOCUMENT', 'journal document is missing an integer "version"');
  }
  if (version !== JOURNAL_VERSION) {
    throw new JournalError(
      'UNSUPPORTED_VERSION',
      `unsupported journal format version ${version} (this build supports ${JOURNAL_VERSION})`,
    );
  }
  const rawEvents: unknown = document.events;
  if (!Array.isArray(rawEvents)) {
    throw new JournalError('BAD_DOCUMENT', 'journal document "events" must be an array');
  }

  const journal = createJournal(registry);
  rawEvents.forEach((raw: unknown, index: number) => {
    if (!isPlainObject(raw)) {
      throw new JournalError('BAD_DOCUMENT', `event at index ${index} must be a JSON object`);
    }
    const seq: unknown = raw.seq;
    if (typeof seq !== 'number' || !Number.isInteger(seq) || seq < 1) {
      throw new JournalError(
        'INVALID_SEQUENCE',
        `event at index ${index} has an invalid sequence number: ${String(seq)}`,
      );
    }
    if (seq !== index + 1) {
      throw new JournalError(
        'INVALID_SEQUENCE',
        `event at index ${index} has sequence number ${seq}, expected ${index + 1}`,
      );
    }
    const type: unknown = raw.type;
    if (typeof type !== 'string') {
      throw new JournalError('BAD_DOCUMENT', `event at index ${index} has a non-string "type"`);
    }
    const definition = registry.get(type);
    if (!definition) {
      throw new JournalError(
        'UNKNOWN_EVENT_TYPE',
        `event at index ${index} has unregistered type "${type}"`,
      );
    }
    const payload: unknown = raw.payload;
    if (!isJsonCompatible(payload)) {
      throw new JournalError(
        'INVALID_PAYLOAD',
        `event at index ${index} ("${type}"): payload must contain only JSON-compatible values`,
      );
    }
    const validation = definition.validate(payload);
    if (!validation.ok) {
      throw new JournalError(
        'INVALID_PAYLOAD',
        `event at index ${index} ("${type}"): ${validation.reason}`,
      );
    }
    journal.append(type, payload);
  });
  return journal;
}
