/**
 * The Narrator's error model: one typed error class with stable codes,
 * mirroring the journal, gate, and LLM error patterns so call sites branch
 * on codes uniformly. The values are public API and are never renamed
 * casually.
 *
 * Only configuration problems throw. LLM failures during `propose` are
 * declines — the attempt is given up, never an error.
 */

/** Stable error codes thrown by the narrator. */
export type NarratorErrorCode = 'INVALID_CONFIG';

/** The only error type the narrator throws. */
export class NarratorError extends Error {
  /** Stable machine-readable code. */
  readonly code: NarratorErrorCode;

  constructor(code: NarratorErrorCode, message: string) {
    super(message);
    this.name = 'NarratorError';
    this.code = code;
  }
}
