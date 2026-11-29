/**
 * The turn loop's error model: one typed error class with stable codes,
 * mirroring the journal, randomness, and gate error patterns so call sites
 * branch on codes uniformly. The values are public API and are never
 * renamed casually.
 *
 * Only configuration and request-shape problems throw; content problems
 * are rejections and skips, never errors.
 */

/** Stable error codes thrown by the turn loop. */
export type TurnLoopErrorCode =
  | 'INVALID_CONFIG'
  | 'INVALID_TURN'
  | 'INVALID_PHASES'
  | 'INVALID_STATE';

/** The only error type the turn loop throws. */
export class TurnLoopError extends Error {
  /** Stable machine-readable code. */
  readonly code: TurnLoopErrorCode;

  constructor(code: TurnLoopErrorCode, message: string) {
    super(message);
    this.name = 'TurnLoopError';
    this.code = code;
  }
}
