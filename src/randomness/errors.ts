/**
 * The randomness service's error model: one typed error class with stable
 * codes, mirroring the journal's `JournalError` pattern so call sites
 * branch on codes uniformly. The values are public API and are never
 * renamed casually.
 */

/** Stable error codes thrown by the randomness service. */
export type RandomnessErrorCode =
  | 'INVALID_SEED'
  | 'INVALID_BANK'
  | 'INVALID_COUNT'
  | 'INVALID_SIDES'
  | 'INVALID_RANGE'
  | 'EMPTY_ITEMS'
  | 'INVALID_CONFIG'
  | 'BAD_DRAW_RECORD'
  | 'REPLAY_MISMATCH';

/** The only error type the randomness service throws. */
export class RandomnessError extends Error {
  /** Stable machine-readable code. */
  readonly code: RandomnessErrorCode;

  constructor(code: RandomnessErrorCode, message: string) {
    super(message);
    this.name = 'RandomnessError';
    this.code = code;
  }
}
