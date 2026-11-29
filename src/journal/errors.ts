/**
 * The journal's error model: one typed error class with stable codes
 * (design Decision 9). Call sites branch on `code`; the values are public
 * API and are never renamed casually.
 */

/** Stable error codes thrown by the event journal. */
export type JournalErrorCode =
  | 'UNKNOWN_EVENT_TYPE'
  | 'INVALID_PAYLOAD'
  | 'INVALID_SEQUENCE'
  | 'DUPLICATE_EVENT_TYPE'
  | 'BAD_DOCUMENT'
  | 'UNSUPPORTED_VERSION'
  | 'FILE_NOT_FOUND';

/** The only error type the event journal throws. */
export class JournalError extends Error {
  /** Stable machine-readable code. */
  readonly code: JournalErrorCode;

  constructor(code: JournalErrorCode, message: string) {
    super(message);
    this.name = 'JournalError';
    this.code = code;
  }
}
