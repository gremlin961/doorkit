/**
 * Degraded mode — degradation as first-class, journaled game state.
 *
 * Reported, never detected: callers report triggers (canonical constants
 * `llm_down`, `budget_exhausted`, `three_strikes` — or their own, recorded
 * verbatim); every transition is a `degraded.entered` / `degraded.exited`
 * journal fact; the status is queryable and initializes from the journal;
 * replay re-materializes it through the tolerant fold. The player sees the
 * status because games compose it into view-models — degradation is a game
 * state, never an error path.
 */
export * from './types.js';
export * from './errors.js';
export * from './events.js';
export * from './tracker.js';
