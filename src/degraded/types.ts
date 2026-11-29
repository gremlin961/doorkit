/**
 * Degraded-mode types — the player-visible degradation state.
 *
 * Degraded mode (LLM down / broke / three strikes) is a first-class game
 * state the player sees, never an error path. The status is plain queryable
 * state that games compose into their view-models; the transitions behind
 * it are journal facts (see events.ts).
 */
import type { Journal } from '../journal/index.js';

/** The degradation state: normal, or degraded with the latest reported trigger. */
export interface DegradedStatus {
  /** True while degraded. */
  readonly degraded: boolean;
  /** The most recently reported trigger, when degraded. */
  readonly trigger?: string;
  /** The most recent report's detail, when one was supplied. */
  readonly detail?: string;
}

/** Configuration for a degradation tracker. */
export interface DegradationTrackerConfig {
  /** The session journal; degradation transitions are recorded here. */
  readonly journal: Journal;
}

/** The owner of degraded-mode state. */
export interface DegradationTracker {
  /**
   * Report a degradation trigger. Journals a `degraded.entered` fact —
   * every report is a fact, even while already degraded — and returns the
   * new status, which names the most recent trigger.
   */
  report(trigger: string, detail?: string): DegradedStatus;

  /**
   * Resume normal operation. Journals a `degraded.exited` fact; a no-op
   * that journals nothing when not degraded.
   */
  resume(): DegradedStatus;

  /** The current status — compose this into player-visible view-models. */
  readonly status: DegradedStatus;
}
