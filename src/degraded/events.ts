/**
 * Degraded-mode event types — degradation as recorded facts.
 *
 * `degraded.entered` records that a caller reported a degradation trigger
 * (the canonical `llm_down` / `budget_exhausted` / `three_strikes`, or a
 * game's own, recorded verbatim); `degraded.exited` records the return to
 * normal operation. Games register these definitions alongside the core
 * and turn event types when assembling their journal; a forgotten
 * registration fails at first append with the journal's precise
 * `UNKNOWN_EVENT_TYPE` error.
 *
 * `applyDegradedEvent` folds these events into a `DegradedStatus` — the
 * same tolerant pattern as `applyDeltaEvent`, exported for games' reducers
 * so replay re-materializes degraded status exactly.
 */
import { invalidPayload, isPlainObject, validPayload } from '../journal/index.js';
import type { EventTypeDefinition, JournalEvent } from '../journal/index.js';
import type { DegradedStatus } from './types.js';

/** Built-in event type: a degradation trigger was reported. */
export const DEGRADED_ENTERED = 'degraded.entered';

/** Built-in event type: normal operation resumed. */
export const DEGRADED_EXITED = 'degraded.exited';

/** The status of a session that has never degraded (also the fold's reset value). */
export const NORMAL_STATUS: DegradedStatus = Object.freeze({ degraded: false });

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0;
}

/** `degraded.entered`: requires a non-empty `trigger`; optional non-empty `detail`. */
export const degradedEnteredEvent: EventTypeDefinition = {
  type: DEGRADED_ENTERED,
  validate: (payload) => {
    if (!isPlainObject(payload)) {
      return invalidPayload('payload must be a JSON object');
    }
    if (!isNonEmptyString(payload.trigger)) {
      return invalidPayload('"trigger" must be a non-empty string');
    }
    if (payload.detail !== undefined && !isNonEmptyString(payload.detail)) {
      return invalidPayload('"detail" must be a non-empty string when present');
    }
    return validPayload;
  },
};

/**
 * `degraded.exited`: requires a JSON object payload — the tracker journals
 * `{}`. Extra fields are tolerated, consistent with every other event
 * validator, so a game may record why it resumed alongside the fact.
 */
export const degradedExitedEvent: EventTypeDefinition = {
  type: DEGRADED_EXITED,
  validate: (payload) => {
    if (!isPlainObject(payload)) {
      return invalidPayload('payload must be a JSON object');
    }
    return validPayload;
  },
};

/** The degraded-mode event definitions games register alongside the others. */
export const degradedEventDefinitions: readonly EventTypeDefinition[] = [
  degradedEnteredEvent,
  degradedExitedEvent,
];

/**
 * Folds a degraded-mode event into a status using the same application
 * semantics live play used. Tolerant by design: events of other types and
 * malformed payloads leave the status unchanged, so reducers stay total
 * over every registered event type. Entered events accumulate — the latest
 * well-formed report wins — and any object-payload exit returns to normal.
 */
export function applyDegradedEvent(status: DegradedStatus, event: JournalEvent): DegradedStatus {
  if (!isPlainObject(event.payload)) {
    return status;
  }
  if (event.type === DEGRADED_ENTERED) {
    const { trigger, detail } = event.payload;
    if (!isNonEmptyString(trigger)) {
      return status; // malformed — tolerate.
    }
    if (detail !== undefined && !isNonEmptyString(detail)) {
      return status; // partially malformed — tolerate whole.
    }
    return Object.freeze({
      degraded: true,
      trigger,
      ...(detail !== undefined ? { detail } : {}),
    });
  }
  if (event.type === DEGRADED_EXITED) {
    return NORMAL_STATUS;
  }
  return status;
}
