/**
 * The degradation tracker: degraded mode as first-class, journaled state.
 *
 * Reported, never detected: the tracker records what callers assert — no
 * I/O, no probing, no judgment, so Layer 0 stays deterministic and offline.
 * Layer 1 services report `llm_down` and `budget_exhausted`; games map the
 * turn loop's skipped phases to `three_strikes` and switch proposal sources
 * (e.g., to a seed bank) when `status.degraded` — the wiring is the game's.
 *
 * Every transition is a journal fact: each report journals `degraded.entered`
 * (even while already degraded — the latest report wins), resume journals
 * `degraded.exited`, and resume-while-normal journals nothing. The status
 * initializes by folding the journal's existing degraded events, so a
 * resumed session starts in the truth; the same fold is exported for games'
 * reducers, so replay reproduces live status exactly.
 */
import { DEGRADED_ENTERED, DEGRADED_EXITED, NORMAL_STATUS, applyDegradedEvent } from './events.js';
import { DegradedError } from './errors.js';
import type {
  DegradationTracker,
  DegradationTrackerConfig,
  DegradedStatus,
} from './types.js';

/** Canonical trigger: the LLM endpoint is unreachable or failing. */
export const LLM_DOWN = 'llm_down';

/** Canonical trigger: the token budget is spent — "broke". */
export const BUDGET_EXHAUSTED = 'budget_exhausted';

/** Canonical trigger: a phase exhausted its attempts — three strikes. */
export const THREE_STRIKES = 'three_strikes';

/**
 * Creates a degradation tracker. Configuration is validated at construction;
 * the status initializes from degraded events already in the journal.
 */
export function createDegradationTracker(config: DegradationTrackerConfig): DegradationTracker {
  const journal = config.journal;
  if (!journal || typeof journal.append !== 'function' || !Array.isArray(journal.events)) {
    throw new DegradedError('INVALID_CONFIG', 'journal must be a DoorKit event journal');
  }

  // Initialize from the journal: a resumed session starts in the truth.
  let status: DegradedStatus = NORMAL_STATUS;
  for (const event of journal.events) {
    status = applyDegradedEvent(status, event);
  }

  return {
    get status(): DegradedStatus {
      return status;
    },

    report(trigger: string, detail?: string): DegradedStatus {
      if (typeof trigger !== 'string' || trigger.length === 0) {
        throw new DegradedError('INVALID_TRIGGER', 'trigger must be a non-empty string');
      }
      if (detail !== undefined && (typeof detail !== 'string' || detail.length === 0)) {
        throw new DegradedError('INVALID_TRIGGER', 'detail must be a non-empty string when supplied');
      }
      const payload: { trigger: string; detail?: string } = { trigger };
      if (detail !== undefined) {
        payload.detail = detail;
      }
      journal.append(DEGRADED_ENTERED, payload);
      status = Object.freeze({
        degraded: true,
        trigger,
        ...(detail !== undefined ? { detail } : {}),
      });
      return status;
    },

    resume(): DegradedStatus {
      if (!status.degraded) {
        return status; // no-op: journal nothing.
      }
      journal.append(DEGRADED_EXITED, {});
      status = NORMAL_STATUS;
      return status;
    },
  };
}
