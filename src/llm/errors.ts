/**
 * The LLM seam's error model: one typed error class with stable codes,
 * mirroring the journal, gate, and degraded error patterns so call sites
 * branch on codes uniformly. The values are public API and are never
 * renamed casually.
 *
 * Only configuration problems throw — a missing environment variable or a
 * malformed client config fails construction, before any network use.
 * Transport failures during `complete` are structured results, never
 * errors.
 */

/** Stable error codes thrown at LLM client construction. */
export type LlmErrorCode = 'MISSING_CONFIG' | 'INVALID_CONFIG';

/** The only error type the LLM seam throws. */
export class LlmError extends Error {
  /** Stable machine-readable code. */
  readonly code: LlmErrorCode;

  constructor(code: LlmErrorCode, message: string) {
    super(message);
    this.name = 'LlmError';
    this.code = code;
  }
}
