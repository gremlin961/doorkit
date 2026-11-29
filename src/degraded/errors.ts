/**
 * The degraded-mode error model: one typed error class with stable codes,
 * mirroring the journal, gate, and turn-loop error patterns so call sites
 * branch on codes uniformly. The values are public API and are never
 * renamed casually.
 *
 * Only configuration and call-shape problems throw; degradation itself
 * never throws — reporting and resuming are normal outcomes.
 */

/** Stable error codes thrown by the degradation tracker. */
export type DegradedErrorCode = 'INVALID_CONFIG' | 'INVALID_TRIGGER';

/** The only error type the degradation tracker throws. */
export class DegradedError extends Error {
  /** Stable machine-readable code. */
  readonly code: DegradedErrorCode;

  constructor(code: DegradedErrorCode, message: string) {
    super(message);
    this.name = 'DegradedError';
    this.code = code;
  }
}
