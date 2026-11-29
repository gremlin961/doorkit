/**
 * Event type registry — maps event type names to payload validators.
 *
 * The journal validates structure at the boundary; the semantic shape of a
 * payload belongs to the component that produces those events (the turn loop
 * owns state deltas, the randomness service owns dice results, the
 * ContentProposal schema owns proposal payloads). Games may register
 * additional event types alongside the built-in resolved-fact categories.
 */
import { JournalError } from './errors.js';
import type {
  EventTypeDefinition,
  EventTypeRegistry,
  JsonObject,
  PayloadValidation,
} from './types.js';

/** Accepted-payload validation result. */
export const validPayload: PayloadValidation = { ok: true };

/** Rejected-payload validation result with a human-readable reason. */
export function invalidPayload(reason: string): PayloadValidation {
  return { ok: false, reason };
}

/** Whether a value is a plain JSON object (not an array or class instance). */
export function isPlainObject(value: unknown): value is JsonObject {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return false;
  }
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

/**
 * Whether a value round-trips through JSON exactly: strings, finite numbers,
 * booleans, null, arrays, and plain objects only — no `undefined`,
 * functions, symbols, bigints, `NaN`/`Infinity`, `Date`s, maps, or class
 * instances. This gate is what keeps serialize/deserialize lossless.
 */
export function isJsonCompatible(value: unknown): boolean {
  if (value === null) {
    return true;
  }
  switch (typeof value) {
    case 'string':
    case 'boolean':
      return true;
    case 'number':
      return Number.isFinite(value);
    case 'object':
      break;
    default:
      return false;
  }
  if (Array.isArray(value)) {
    return value.every((element) => isJsonCompatible(element));
  }
  if (!isPlainObject(value)) {
    return false;
  }
  if (Object.getOwnPropertySymbols(value).length > 0) {
    return false;
  }
  return Object.values(value).every((element) => isJsonCompatible(element));
}

/** Creates a registry, optionally pre-loaded with event type definitions. */
export function createEventTypeRegistry(
  definitions: readonly EventTypeDefinition[] = [],
): EventTypeRegistry {
  const byType = new Map<string, EventTypeDefinition>();
  const registry: EventTypeRegistry = {
    register(definition: EventTypeDefinition): void {
      if (byType.has(definition.type)) {
        throw new JournalError(
          'DUPLICATE_EVENT_TYPE',
          `event type "${definition.type}" is already registered`,
        );
      }
      byType.set(definition.type, definition);
    },
    has(type: string): boolean {
      return byType.has(type);
    },
    get(type: string): EventTypeDefinition | undefined {
      return byType.get(type);
    },
    get types(): readonly string[] {
      return [...byType.keys()];
    },
  };
  for (const definition of definitions) {
    registry.register(definition);
  }
  return registry;
}

// --- Built-in resolved-fact event types (design Decision 2) ---

/** Built-in event type: an engine-adjudicated state change. */
export const STATE_DELTA = 'state.delta';

/** Built-in event type: an engine-owned dice result, recorded as a fact. */
export const DICE_ROLLED = 'dice.rolled';

/** Built-in event type: accepted content. */
export const CONTENT_ACCEPTED = 'content.accepted';

/** Built-in event type: a rejected proposal, carrying its rejection reasons. */
export const CONTENT_REJECTED = 'content.rejected';

function requireJsonObject(payload: unknown): PayloadValidation {
  if (!isPlainObject(payload) || !isJsonCompatible(payload)) {
    return invalidPayload(
      'payload must be a JSON object containing only JSON-compatible values',
    );
  }
  return validPayload;
}

function requireProposal(payload: unknown): PayloadValidation {
  const check = requireJsonObject(payload);
  if (!check.ok) {
    return check;
  }
  if (!isPlainObject((payload as JsonObject).proposal)) {
    return invalidPayload('"proposal" must be a JSON object');
  }
  return validPayload;
}

/** `state.delta`: any JSON object; its shape is owned by the turn-loop change. */
export const stateDeltaEvent: EventTypeDefinition = {
  type: STATE_DELTA,
  validate: requireJsonObject,
};

/** `dice.rolled`: requires `rolls` — a non-empty array of finite numbers. */
export const diceRolledEvent: EventTypeDefinition = {
  type: DICE_ROLLED,
  validate: (payload) => {
    const check = requireJsonObject(payload);
    if (!check.ok) {
      return check;
    }
    const rolls: unknown = (payload as JsonObject).rolls;
    if (!Array.isArray(rolls) || rolls.length === 0) {
      return invalidPayload('"rolls" must be a non-empty array of numbers');
    }
    if (!rolls.every((roll) => typeof roll === 'number' && Number.isFinite(roll))) {
      return invalidPayload('"rolls" must contain only finite numbers');
    }
    return validPayload;
  },
};

/** `content.accepted`: requires a `proposal` JSON object. */
export const contentAcceptedEvent: EventTypeDefinition = {
  type: CONTENT_ACCEPTED,
  validate: requireProposal,
};

/** `content.rejected`: requires a `proposal` object and non-empty `reasons`. */
export const contentRejectedEvent: EventTypeDefinition = {
  type: CONTENT_REJECTED,
  validate: (payload) => {
    const check = requireProposal(payload);
    if (!check.ok) {
      return check;
    }
    const reasons: unknown = (payload as JsonObject).reasons;
    if (!Array.isArray(reasons) || reasons.length === 0) {
      return invalidPayload('"reasons" must be a non-empty array of strings');
    }
    if (!reasons.every((reason) => typeof reason === 'string' && reason.length > 0)) {
      return invalidPayload('"reasons" must contain only non-empty strings');
    }
    return validPayload;
  },
};

/** The four built-in resolved-fact event types shipped with DoorKit core. */
export const coreEventTypeDefinitions: readonly EventTypeDefinition[] = [
  stateDeltaEvent,
  diceRolledEvent,
  contentAcceptedEvent,
  contentRejectedEvent,
];

/** A registry pre-loaded with the built-in resolved-fact event types. */
export function createDefaultEventTypeRegistry(): EventTypeRegistry {
  return createEventTypeRegistry(coreEventTypeDefinitions);
}
