/**
 * The NPC Actor's error model: one typed error class with stable codes,
 * mirroring the narrator, journal, gate, and LLM error patterns so call
 * sites branch on codes uniformly. The values are public API and are
 * never renamed casually.
 *
 * Only configuration problems throw. LLM failures during `propose` are
 * declines — the attempt is given up, never an error.
 */

/** Stable error codes thrown by the NPC actor. */
export type NpcActorErrorCode = 'INVALID_CONFIG';

/** The only error type the NPC actor throws. */
export class NpcActorError extends Error {
  /** Stable machine-readable code. */
  readonly code: NpcActorErrorCode;

  constructor(code: NpcActorErrorCode, message: string) {
    super(message);
    this.name = 'NpcActorError';
    this.code = code;
  }
}
