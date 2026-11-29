/**
 * Randomness Service types — the engine's only source of outcomes.
 *
 * DoorKit's prime directive: "The LLM proposes; the engine validates and
 * bounds." Outcomes come from engine-owned dice, never from the LLM; every
 * draw is recorded to the event journal as a resolved fact so sessions stay
 * replayable from the journal alone.
 */
import type { Journal } from '../journal/index.js';

/**
 * Options for a draw: which seed bank to draw from, plus an optional
 * caller label recorded with the fact for auditability (e.g.
 * `"request": "goblin attack roll"`). `request` must be a string when
 * present; it is carried verbatim into the journaled payload.
 */
export interface DrawOptions {
  /** Bank name; omitted means the service's default bank. */
  readonly bank?: string;
  /** Optional caller label recorded with the fact. */
  readonly request?: string;
}

/** Result of a dice roll: the individual rolls and their total. */
export interface DiceRoll {
  /** One value per die, each uniformly distributed over 1..sides. */
  readonly rolls: readonly number[];
  /** Sum of the rolls. */
  readonly total: number;
}

/** The kinds of draws the service performs and records. */
export type DrawKind = 'dice' | 'int' | 'pick' | 'shuffle';

/** Recorded fact for a dice draw: `count` rolls of `sides`-sided dice. */
export interface DiceDrawRecord {
  readonly kind: 'dice';
  readonly bank: string;
  /** The rolled faces. */
  readonly rolls: readonly number[];
  readonly count: number;
  readonly sides: number;
  readonly request?: string;
}

/** Recorded fact for a range-integer draw. */
export interface IntDrawRecord {
  readonly kind: 'int';
  readonly bank: string;
  /** The drawn value. */
  readonly rolls: readonly number[];
  readonly min: number;
  readonly max: number;
  readonly request?: string;
}

/** Recorded fact for a pick: the chosen index into the caller's items. */
export interface PickDrawRecord {
  readonly kind: 'pick';
  readonly bank: string;
  /** The chosen index. */
  readonly rolls: readonly number[];
  readonly itemCount: number;
  readonly request?: string;
}

/**
 * Recorded fact for a shuffle: the resulting permutation, where
 * `rolls[p]` is the original index of the element now at position `p`.
 */
export interface ShuffleDrawRecord {
  readonly kind: 'shuffle';
  readonly bank: string;
  /** The permutation: result position → original index. */
  readonly rolls: readonly number[];
  readonly itemCount: number;
  readonly request?: string;
}

/**
 * The payload recorded on every successful draw — a `dice.rolled` journal
 * event. Outcome values plus everything needed to re-execute the draw
 * deterministically (the draw shape), which is what makes deterministic
 * resume possible without leaking generator state into the journal.
 */
export type DrawRecord =
  | DiceDrawRecord
  | IntDrawRecord
  | PickDrawRecord
  | ShuffleDrawRecord;

/** Configuration for a randomness service. */
export interface RandomnessConfig {
  /**
   * The session seed: a non-negative integer below 2^32, or a non-empty
   * string (hashed to derive the generator seeds). Persisting the seed
   * alongside the journal is the session-setup owner's job, not this
   * service's.
   */
  readonly seed: string | number;
  /**
   * The session journal. Every successful draw appends exactly one
   * `dice.rolled` fact here; resume positions the banks from it.
   */
  readonly journal: Journal;
  /** Name of the default bank. Defaults to `"default"`. */
  readonly defaultBank?: string;
}

/** The engine's only source of randomness and outcomes. */
export interface RandomnessService {
  /**
   * Roll `count` dice with `sides` sides each. Returns the individual
   * rolls (each uniform over 1..sides) and their total, and records the
   * roll as a journal fact.
   */
  rollDice(count: number, sides: number, options?: DrawOptions): DiceRoll;

  /**
   * Draw a uniform integer in the closed range [min, max] and record it
   * as a journal fact.
   */
  intInclusive(min: number, max: number, options?: DrawOptions): number;

  /**
   * Pick one element uniformly from a non-empty array and record the
   * chosen index as a journal fact.
   */
  pick<T>(items: readonly T[], options?: DrawOptions): T;

  /**
   * Shuffle a copy of the given non-empty array (Fisher–Yates) and record
   * the resulting permutation as a journal fact. The input array is not
   * modified.
   */
  shuffle<T>(items: readonly T[], options?: DrawOptions): readonly T[];
}
