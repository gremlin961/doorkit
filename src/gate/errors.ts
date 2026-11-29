/**
 * The validation gate's error model: one typed error class with stable
 * codes, mirroring the journal and randomness error patterns so call sites
 * branch on codes uniformly. The values are public API and are never
 * renamed casually.
 *
 * Only construction and state-shape problems throw; proposal problems are
 * rejections, never errors.
 */

/** Stable error codes thrown by the validation gate. */
export type GateErrorCode = 'INVALID_CONFIG' | 'INVALID_STATE';

/** The only error type the validation gate throws. */
export class GateError extends Error {
  /** Stable machine-readable code. */
  readonly code: GateErrorCode;

  constructor(code: GateErrorCode, message: string) {
    super(message);
    this.name = 'GateError';
    this.code = code;
  }
}
