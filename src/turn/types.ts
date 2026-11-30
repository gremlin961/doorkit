/**
 * Turn loop types — the owner of turn structure.
 *
 * Code owns the structure, never the LLM: the loop runs declared phases in
 * their declared order, journals the structure as facts, sends every
 * proposal through the validation gate, and applies accepted effects as
 * journaled state deltas. The proposal source fills content within a
 * phase; it cannot add, remove, or reorder phases.
 */
import type { ContentProposal, Journal, JsonObject, ValidationGate } from '../index.js';

/** Configuration for a turn loop. */
export interface TurnLoopConfig {
  /** The session journal; turn structure and state deltas are recorded here. */
  readonly journal: Journal;
  /** The validation gate; every proposal passes through it. */
  readonly gate: ValidationGate;
  /**
   * Maximum proposal attempts per phase before the phase is skipped.
   * Defaults to 3 — the three-strikes convention degraded mode builds on.
   */
  readonly maxAttempts?: number;
}

/** What the proposal source is asked for, per attempt. */
export interface ProposalRequest {
  /** The turn number, as given to `runTurn`. */
  readonly turn: number;
  /** The phase being filled. */
  readonly phase: string;
  /** The current state (after prior phases' effects). */
  readonly state: JsonObject;
  /** 1-based attempt number within the phase. */
  readonly attempt: number;
  /** The previous attempt's rejection reasons, when retrying. */
  readonly previousReasons?: readonly string[];
}

/**
 * Supplies proposals for phases. Returns a proposal-shaped value (the gate
 * validates it) or `null` to decline the attempt — either directly or as
 * the promise of one, since Layer 1 services (LLM-backed) are inherently
 * async; the loop awaits the promise and evaluates the resolved value.
 * Layer 0 tests use deterministic sources; Layer 1 services adapt LLM
 * output and seed banks to this interface.
 */
export type ProposalSource = (request: ProposalRequest) => unknown;

/** How one phase ended. */
export interface PhaseOutcome {
  readonly phase: string;
  /** `completed` (content accepted and applied) or `skipped` (attempts exhausted). */
  readonly status: 'completed' | 'skipped';
  /** Attempts consumed. */
  readonly attempts: number;
  /** The accepted proposal, when completed. */
  readonly proposal?: ContentProposal;
  /** The last rejection reasons, when skipped. */
  readonly reasons?: readonly string[];
}

/** A request to run one declared turn. */
export interface TurnRequest {
  /** The turn number (the game owns numbering; it is recorded as given). */
  readonly turn: number;
  /** The declared phase names, in order. */
  readonly phases: readonly string[];
  /** The current game state; not mutated. */
  readonly state: JsonObject;
  /** The proposal source for this turn. */
  readonly source: ProposalSource;
}

/** The result of running one turn. */
export interface TurnResult {
  /** The state after the turn (phases' applied effects threaded through). */
  readonly state: JsonObject;
  /** One outcome per declared phase, in order. */
  readonly phases: readonly PhaseOutcome[];
}

/**
 * The owner of turn structure.
 */
export interface TurnLoop {
  /**
   * Run one turn: journal the declared structure, run each phase in order
   * (source → gate → apply), and return the resulting state plus per-phase
   * outcomes. The source may answer synchronously or with a promise; the
   * loop awaits it either way. The input state is not mutated.
   */
  runTurn(request: TurnRequest): Promise<TurnResult>;
}
