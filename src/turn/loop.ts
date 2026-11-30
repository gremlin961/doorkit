/**
 * The turn loop: code owns the structure, never the LLM.
 *
 * `runTurn` executes one declared turn: it journals the declared structure
 * (`turn.started`), then runs each phase in order — ask the proposal
 * source (up to `maxAttempts`, default three strikes), send the proposal
 * through the validation gate, and on acceptance apply the effects (via
 * the shared applier, so replay matches live play) and journal the
 * `state.delta` and phase completion. Exhausted attempts skip the phase —
 * journaled with reasons — and the turn continues. Skipping is a normal
 * outcome, never an error; the degraded-mode change builds on it.
 *
 * The source may return its proposal as a promise (Layer 1 content
 * services are inherently async); the loop awaits it and evaluates the
 * resolved value. Synchronous sources behave exactly as before, and a
 * rejecting source propagates, as a throwing sync source always has.
 *
 * The loop decides nothing about content and mutates nothing: the gate is
 * the single checkpoint, the loop threads state and journals facts, and
 * the caller's state object is left untouched.
 */
import { STATE_DELTA, isJsonCompatible, isPlainObject } from '../journal/index.js';
import type { JsonObject } from '../journal/index.js';
import { applyEffects } from './effects.js';
import { TurnLoopError } from './errors.js';
import { TURN_PHASE_COMPLETED, TURN_PHASE_SKIPPED, TURN_STARTED } from './events.js';
import type {
  PhaseOutcome,
  ProposalSource,
  TurnLoop,
  TurnLoopConfig,
  TurnRequest,
  TurnResult,
} from './types.js';

/** The three-strikes default: attempts per phase before it is skipped. */
export const DEFAULT_MAX_ATTEMPTS = 3;

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0;
}

function display(value: unknown): string {
  return typeof value === 'string' ? JSON.stringify(value) : String(value);
}

/**
 * Creates a turn loop. Configuration is validated at construction; turn
 * requests are validated before anything is journaled.
 */
export function createTurnLoop(config: TurnLoopConfig): TurnLoop {
  const journal = config.journal;
  if (!journal || typeof journal.append !== 'function' || !Array.isArray(journal.events)) {
    throw new TurnLoopError('INVALID_CONFIG', 'journal must be a DoorKit event journal');
  }
  const gate = config.gate;
  if (!gate || typeof gate.evaluate !== 'function') {
    throw new TurnLoopError('INVALID_CONFIG', 'gate must be a DoorKit validation gate');
  }
  const maxAttempts = config.maxAttempts ?? DEFAULT_MAX_ATTEMPTS;
  if (!Number.isInteger(maxAttempts) || maxAttempts < 1) {
    throw new TurnLoopError(
      'INVALID_CONFIG',
      `maxAttempts must be an integer >= 1, got ${display(maxAttempts)}`,
    );
  }

  /** Runs one phase to completion or exhaustion; returns its outcome and state. */
  async function runPhase(
    turn: number,
    phase: string,
    state: JsonObject,
    source: ProposalSource,
  ): Promise<{ outcome: PhaseOutcome; state: JsonObject }> {
    let lastReasons: string[] = [];
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      const proposal = await source({
        turn,
        phase,
        state,
        attempt,
        ...(lastReasons.length > 0 ? { previousReasons: lastReasons } : {}),
      });
      if (proposal === null || proposal === undefined) {
        lastReasons = ['source returned no proposal'];
        continue;
      }
      const decision = gate.evaluate(proposal, state, {
        request: `turn ${turn} phase ${phase} attempt ${attempt}`,
      });
      if (decision.accepted && decision.proposal) {
        const newState = applyEffects(state, decision.proposal.effects);
        journal.append(STATE_DELTA, {
          turn,
          phase,
          changes: decision.proposal.effects.map((effect) => ({
            path: effect.path,
            op: effect.op,
            value: effect.value,
          })),
        });
        journal.append(TURN_PHASE_COMPLETED, { turn, phase, attempts: attempt });
        return {
          outcome: {
            phase,
            status: 'completed',
            attempts: attempt,
            proposal: decision.proposal,
          },
          state: newState,
        };
      }
      lastReasons = [...decision.reasons];
    }
    journal.append(TURN_PHASE_SKIPPED, {
      turn,
      phase,
      attempts: maxAttempts,
      reasons: lastReasons,
    });
    return {
      outcome: { phase, status: 'skipped', attempts: maxAttempts, reasons: lastReasons },
      state,
    };
  }

  return {
    async runTurn(request: TurnRequest): Promise<TurnResult> {
      if (!Number.isInteger(request.turn) || request.turn < 1) {
        throw new TurnLoopError(
          'INVALID_TURN',
          `turn must be an integer >= 1, got ${display(request.turn)}`,
        );
      }
      if (
        !Array.isArray(request.phases) ||
        request.phases.length === 0 ||
        !request.phases.every(isNonEmptyString)
      ) {
        throw new TurnLoopError(
          'INVALID_PHASES',
          'phases must be a non-empty array of non-empty strings',
        );
      }
      if (!isPlainObject(request.state) || !isJsonCompatible(request.state)) {
        throw new TurnLoopError('INVALID_STATE', 'state must be a plain JSON object');
      }
      if (typeof request.source !== 'function') {
        throw new TurnLoopError('INVALID_PHASES', 'source must be a function');
      }

      journal.append(TURN_STARTED, { turn: request.turn, phases: [...request.phases] });
      let state = request.state;
      const outcomes: PhaseOutcome[] = [];
      for (const phase of request.phases) {
        const result = await runPhase(request.turn, phase, state, request.source);
        state = result.state;
        outcomes.push(result.outcome);
      }
      return { state, phases: outcomes };
    },
  };
}
