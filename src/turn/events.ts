/**
 * Turn-loop event types — the turn structure as recorded facts.
 *
 * `turn.started` declares a turn's number and phase list (the structure as
 * a fact — code owns it, never the LLM); `turn.phase_completed` and
 * `turn.phase_skipped` record how each phase ended. Games register these
 * definitions alongside the core event types when assembling their
 * journal; a forgotten registration fails at first append with the
 * journal's precise `UNKNOWN_EVENT_TYPE` error.
 *
 * `applyDeltaEvent` folds `state.delta` events into state — the same
 * application semantics live play used, exported for games' reducers so
 * replay is re-materialization of recorded facts, never re-simulation.
 */
import {
  STATE_DELTA,
  invalidPayload,
  isPlainObject,
  validPayload,
} from '../journal/index.js';
import type { EventTypeDefinition, JournalEvent, JsonObject, JsonValue } from '../journal/index.js';
import type { ProposalEffect } from '../proposal/index.js';
import { applyEffects } from './effects.js';

/** Built-in event type: a turn begins, declaring its number and phases. */
export const TURN_STARTED = 'turn.started';

/** Built-in event type: a phase completed with accepted content. */
export const TURN_PHASE_COMPLETED = 'turn.phase_completed';

/** Built-in event type: a phase was skipped after exhausting its attempts. */
export const TURN_PHASE_SKIPPED = 'turn.phase_skipped';

function isInt(value: unknown, min: number): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= min;
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0;
}

function isNonEmptyStringArray(value: unknown): value is string[] {
  return (
    Array.isArray(value) &&
    value.length > 0 &&
    value.every((element) => isNonEmptyString(element))
  );
}

/** `turn.started`: requires `turn` (integer ≥ 1) and `phases` (non-empty strings). */
export const turnStartedEvent: EventTypeDefinition = {
  type: TURN_STARTED,
  validate: (payload) => {
    if (!isPlainObject(payload)) {
      return invalidPayload('payload must be a JSON object');
    }
    const record = payload as JsonObject;
    if (!isInt(record.turn, 1)) {
      return invalidPayload('"turn" must be an integer >= 1');
    }
    if (!isNonEmptyStringArray(record.phases)) {
      return invalidPayload('"phases" must be a non-empty array of non-empty strings');
    }
    return validPayload;
  },
};

/** `turn.phase_completed`: requires `turn`, `phase`, and `attempts` (integer ≥ 1). */
export const turnPhaseCompletedEvent: EventTypeDefinition = {
  type: TURN_PHASE_COMPLETED,
  validate: (payload) => {
    if (!isPlainObject(payload)) {
      return invalidPayload('payload must be a JSON object');
    }
    const record = payload as JsonObject;
    if (!isInt(record.turn, 1)) {
      return invalidPayload('"turn" must be an integer >= 1');
    }
    if (!isNonEmptyString(record.phase)) {
      return invalidPayload('"phase" must be a non-empty string');
    }
    if (!isInt(record.attempts, 1)) {
      return invalidPayload('"attempts" must be an integer >= 1');
    }
    return validPayload;
  },
};

/** `turn.phase_skipped`: as completed, plus non-empty `reasons`. */
export const turnPhaseSkippedEvent: EventTypeDefinition = {
  type: TURN_PHASE_SKIPPED,
  validate: (payload) => {
    const check = turnPhaseCompletedEvent.validate(payload);
    if (!check.ok) {
      return check;
    }
    const record = payload as JsonObject;
    if (!isNonEmptyStringArray(record.reasons)) {
      return invalidPayload('"reasons" must be a non-empty array of non-empty strings');
    }
    return validPayload;
  },
};

/** The turn-loop event definitions games register alongside the core four. */
export const turnEventDefinitions: readonly EventTypeDefinition[] = [
  turnStartedEvent,
  turnPhaseCompletedEvent,
  turnPhaseSkippedEvent,
];

/**
 * Folds a `state.delta` event into game state using the same application
 * semantics live play used. Tolerant by design: events of other types and
 * foreign or malformed `state.delta` payloads leave the state unchanged,
 * so reducers stay total over every registered event type.
 */
export function applyDeltaEvent<S extends JsonObject>(state: S, event: JournalEvent): S {
  if (event.type !== STATE_DELTA || !isPlainObject(event.payload)) {
    return state;
  }
  const changes: unknown = (event.payload as JsonObject).changes;
  if (!Array.isArray(changes)) {
    return state;
  }
  const effects: ProposalEffect[] = [];
  for (const change of changes) {
    if (
      isPlainObject(change) &&
      isNonEmptyString(change.path) &&
      (change.op === 'set' || change.op === 'add') &&
      'value' in change
    ) {
      effects.push({ path: change.path, op: change.op, value: change.value as JsonValue });
    }
  }
  return applyEffects(state, effects) as S;
}
