/**
 * Event journal types — the append-only record of RESOLVED FACTS.
 *
 * DoorKit's prime directive: "The LLM proposes; the engine validates and
 * bounds." The engine owns all state and outcomes; this journal records
 * every resolved fact — state deltas, dice results, content decisions, and
 * rejected proposals with reasons — as typed events. Replay is
 * re-materialization from these facts, never re-simulation.
 */

/** A JSON primitive value. */
export type JsonPrimitive = string | number | boolean | null;

/** A JSON object: string keys mapping to JSON-compatible values. */
export interface JsonObject {
  readonly [key: string]: JsonValue;
}

/**
 * A JSON-compatible value — the only kind of payload an event may carry.
 * Restricting payloads to JSON-compatible values is what makes
 * serialize/deserialize lossless and the journal deterministic.
 */
export type JsonValue = JsonPrimitive | readonly JsonValue[] | JsonObject;

/** A recorded fact: journal-assigned sequence, registered type, validated payload. */
export interface JournalEvent {
  readonly seq: number;
  readonly type: string;
  readonly payload: JsonValue;
}

/**
 * A pure reducer that folds a recorded event into game state.
 *
 * Reducer contract: a pure function of (state, event) — no I/O, no
 * randomness, no clock — and total over every registered event type. The
 * journal records resolved facts and never adjudicates; outcomes arrive as
 * recorded events.
 */
export type EventReducer<S> = (state: S, event: JournalEvent) => S;

/** Result of validating an event payload against its registered type. */
export type PayloadValidation =
  | { readonly ok: true }
  | { readonly ok: false; readonly reason: string };

/** Validates that a payload is a well-formed fact for its event type. */
export type PayloadValidator = (payload: unknown) => PayloadValidation;

/** A registered event type: its name and payload validator. */
export interface EventTypeDefinition {
  readonly type: string;
  readonly validate: PayloadValidator;
}

/**
 * Registry of known event types. DoorKit core ships the four built-in
 * resolved-fact categories; games may register additional types.
 */
export interface EventTypeRegistry {
  /** Register a new event type. Rejects duplicates. */
  register(definition: EventTypeDefinition): void;
  /** Whether the event type is registered. */
  has(type: string): boolean;
  /** The registered definition for a type, if any. */
  get(type: string): EventTypeDefinition | undefined;
  /** All registered type names, in registration order. */
  readonly types: readonly string[];
}
