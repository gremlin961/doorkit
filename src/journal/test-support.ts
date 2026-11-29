/**
 * Shared test support for the journal suites: error-capture helpers, a
 * deterministic session fixture, and a pure reducer over the four built-in
 * event types. Not part of the public package API.
 */
import { JournalError } from './errors.js';
import { createJournal } from './journal.js';
import {
  CONTENT_ACCEPTED,
  CONTENT_REJECTED,
  DICE_ROLLED,
  STATE_DELTA,
} from './registry.js';
import type { Journal } from './journal.js';
import type { EventReducer } from './types.js';

/** Runs fn, expecting it to throw JournalError; returns that error. */
export function captureJournalError(fn: () => unknown): JournalError {
  try {
    fn();
  } catch (error) {
    if (error instanceof JournalError) {
      return error;
    }
    throw error;
  }
  throw new Error('expected the call to throw JournalError');
}

/** Awaits a promise, expecting rejection with JournalError; returns that error. */
export async function captureJournalErrorAsync(
  promise: Promise<unknown>,
): Promise<JournalError> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof JournalError) {
      return error;
    }
    throw error;
  }
  throw new Error('expected the promise to reject with JournalError');
}

/** Game state used across the journal test suites. */
export interface SessionState {
  readonly deltas: number;
  readonly rollTotal: number;
  readonly accepted: number;
  readonly rejections: readonly string[][];
  readonly order: readonly string[];
}

/** The initial state every fold starts from. */
export const initialSessionState: SessionState = {
  deltas: 0,
  rollTotal: 0,
  accepted: 0,
  rejections: [],
  order: [],
};

/** A pure reducer, total over the four built-in event types. */
export const sessionReducer: EventReducer<SessionState> = (state, event) => {
  switch (event.type) {
    case STATE_DELTA: {
      return {
        ...state,
        deltas: state.deltas + 1,
        order: [...state.order, `delta:${event.seq}`],
      };
    }
    case DICE_ROLLED: {
      const { rolls } = event.payload as unknown as { rolls: number[] };
      return {
        ...state,
        rollTotal: state.rollTotal + rolls.reduce((sum, roll) => sum + roll, 0),
        order: [...state.order, `dice:${event.seq}`],
      };
    }
    case CONTENT_ACCEPTED: {
      return {
        ...state,
        accepted: state.accepted + 1,
        order: [...state.order, `accepted:${event.seq}`],
      };
    }
    case CONTENT_REJECTED: {
      const { reasons } = event.payload as unknown as { reasons: string[] };
      return {
        ...state,
        rejections: [...state.rejections, reasons],
        order: [...state.order, `rejected:${event.seq}`],
      };
    }
    default:
      return state;
  }
};

/** Deterministic fixture covering all four core resolved-fact event types. */
export const sessionFixture: [string, unknown][] = [
  [STATE_DELTA, { hp: -1, cause: 'goblin hit' }],
  [DICE_ROLLED, { rolls: [3, 5] }],
  [CONTENT_ACCEPTED, { proposal: { narration: 'The goblin lunges.' } }],
  [
    CONTENT_REJECTED,
    {
      proposal: { narration: 'The goblin recites poetry.' },
      reasons: ['off-theme', 'out of turn'],
    },
  ],
  [DICE_ROLLED, { rolls: [2] }],
  [STATE_DELTA, { hp: -2, cause: 'critical hit' }],
];

/** Builds a journal by appending the whole deterministic fixture. */
export function buildSessionJournal(): Journal {
  const journal = createJournal();
  for (const [type, payload] of sessionFixture) {
    journal.append(type, payload);
  }
  return journal;
}
