/**
 * The event journal: an append-only record of resolved facts.
 *
 * The journal exposes exactly two things — `append` to record a fact and
 * read-only access to what was recorded. It holds no game state: "current
 * state" is always computed by folding recorded events through a
 * consumer-supplied pure reducer (`fold`, `reMaterialize`). The journal
 * records resolved facts and never adjudicates — the engine owns all state
 * and outcomes; dice results and content decisions arrive as recorded
 * events, and replay is re-materialization, never re-simulation.
 */
import { JournalError } from './errors.js';
import { createDefaultEventTypeRegistry, isJsonCompatible } from './registry.js';
import type { EventReducer, EventTypeRegistry, JournalEvent, JsonValue } from './types.js';

/** An append-only journal of typed resolved-fact events. */
export interface Journal {
  /**
   * Recorded events in append order. Each event is deep-frozen; this is a
   * read-only view — the journal exposes no operation that removes,
   * replaces, or reorders recorded events.
   */
  readonly events: readonly JournalEvent[];

  /**
   * Record a resolved fact. The event type must be registered and its
   * payload must pass the registered validator; the journal assigns the
   * next consecutive sequence number (the consumer never supplies `seq`).
   * The payload is snapshotted (cloned) and deep-frozen, so later changes
   * to the caller's object cannot alter the recorded fact.
   */
  append(type: string, payload: unknown): JournalEvent;
}

/** Snapshots a validated payload: structured clone, then deep-freeze. */
function snapshotPayload(payload: unknown): JsonValue {
  const clone: unknown = structuredClone(payload);
  deepFreeze(clone);
  return clone as JsonValue;
}

function deepFreeze(value: unknown): void {
  if (value !== null && typeof value === 'object') {
    for (const child of Object.values(value as Record<string, unknown>)) {
      deepFreeze(child);
    }
    Object.freeze(value);
  }
}

/**
 * Creates a journal. Pass a registry to use custom event types; the default
 * registry carries the four built-in resolved-fact categories.
 */
export function createJournal(
  registry: EventTypeRegistry = createDefaultEventTypeRegistry(),
): Journal {
  const events: JournalEvent[] = [];
  return {
    get events(): readonly JournalEvent[] {
      return events;
    },
    append(type: string, payload: unknown): JournalEvent {
      const definition = registry.get(type);
      if (!definition) {
        throw new JournalError(
          'UNKNOWN_EVENT_TYPE',
          `unknown event type "${type}" (registered: ${registry.types.join(', ') || 'none'})`,
        );
      }
      if (!isJsonCompatible(payload)) {
        throw new JournalError(
          'INVALID_PAYLOAD',
          `event "${type}": payload must contain only JSON-compatible values`,
        );
      }
      const validation = definition.validate(payload);
      if (!validation.ok) {
        throw new JournalError('INVALID_PAYLOAD', `event "${type}": ${validation.reason}`);
      }
      const event: JournalEvent = Object.freeze({
        seq: events.length + 1,
        type,
        payload: snapshotPayload(payload),
      });
      events.push(event);
      return event;
    },
  };
}

/**
 * Folds the given events, in order, through a pure reducer from an initial
 * state. Pass a journal's full event list to re-materialize from scratch,
 * or just the events recorded since the last fold to fold incrementally.
 */
export function fold<S>(
  events: readonly JournalEvent[],
  reducer: EventReducer<S>,
  initialState: S,
): S {
  let state = initialState;
  for (const event of events) {
    state = reducer(state, event);
  }
  return state;
}

/**
 * Re-materializes state from scratch: folds every recorded event from the
 * initial state. Replay is re-materialization of recorded facts — never
 * re-simulation: the only inputs are the recorded events and the initial
 * state, so the same journal always produces the same state.
 */
export function reMaterialize<S>(
  journal: Journal,
  reducer: EventReducer<S>,
  initialState: S,
): S {
  return fold(journal.events, reducer, initialState);
}
