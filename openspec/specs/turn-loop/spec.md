# turn-loop Specification

## Purpose

The turn loop with declared phases: code owns the structure, never the LLM. Phases run in their declared order, every proposal passes the validation gate, accepted effects apply in order as journaled state deltas, exhausted phases skip with journaled reasons, and replay from the journal reproduces live play exactly.

## Requirements

### Requirement: Declared phases run in order
The loop SHALL execute one turn by running its declared phases in the order given, and SHALL journal a turn-start event recording the turn number and the declared phase list before any phase runs. The proposal source SHALL NOT add, remove, or reorder phases.

#### Scenario: Phases run in declared order
- **WHEN** a turn declares phases `setup`, `action`, `closing`
- **THEN** the loop requests proposals for `setup`, then `action`, then `closing`, in that order

#### Scenario: The declared structure is a journal fact
- **WHEN** a turn starts
- **THEN** the journal contains a turn-start event carrying the turn number and the declared phase list

### Requirement: Every proposal passes the gate
For each phase the loop SHALL request a proposal from the source and evaluate it through the validation gate against the current state; no content SHALL be applied without gate acceptance. The source MAY return its proposal as a promise, which the loop SHALL await, treating the resolved value as the attempt's proposal. A rejected proposal SHALL consume one attempt and retry; a source that returns no proposal SHALL consume one attempt.

#### Scenario: Accepted proposal is applied
- **WHEN** the gate accepts a phase's proposal
- **THEN** the proposal's effects are applied and the phase completes

#### Scenario: Rejected proposals retry
- **WHEN** the gate rejects a proposal
- **THEN** the rejection is journaled by the gate, the attempt is consumed, and the source is asked again

#### Scenario: A declined source consumes an attempt
- **WHEN** the source returns no proposal for an attempt
- **THEN** that attempt is consumed and recorded with a reason

#### Scenario: An async source's resolved candidate is evaluated
- **WHEN** a source returns a promise that resolves to a proposal
- **THEN** the loop awaits it and the resolved proposal is evaluated through the gate

#### Scenario: An async decline consumes an attempt
- **WHEN** a source returns a promise that resolves to no proposal
- **THEN** that attempt is consumed and the source is asked again

#### Scenario: Synchronous sources are unchanged
- **WHEN** a source returns its proposal directly, without a promise
- **THEN** the loop evaluates it exactly as before

### Requirement: Accepted effects apply in order as journaled deltas
When the gate accepts a proposal, the loop SHALL apply its effects in their listed order — `set` assigns the value, creating plain-object intermediates as needed; `add` adds to the existing finite number at the path — journal exactly one state-delta event recording the turn, the phase, and the applied changes, then journal the phase completion.

#### Scenario: Set and add semantics
- **WHEN** an accepted proposal sets `location` to `tavern` and adds `-50` to `gold`
- **THEN** the new state has `location: "tavern"` and `gold` reduced by 50

#### Scenario: Set creates missing paths
- **WHEN** an accepted proposal sets `quest.stage` and the state has no `quest`
- **THEN** the new state contains `quest.stage` with the set value

#### Scenario: The delta is a journal fact
- **WHEN** effects are applied
- **THEN** the journal contains one state-delta event carrying the turn, the phase, and the applied changes, followed by a phase-completed event

### Requirement: Exhausted attempts skip the phase
After the configured maximum number of failed attempts for a phase, the loop SHALL skip the phase — journaling a phase-skipped event with the turn, the phase, the attempt count, and the last rejection reasons — and continue with the next phase. Skipping SHALL be a normal outcome, never an error.

#### Scenario: Skip after max attempts
- **WHEN** every attempt of a phase is rejected or declined
- **THEN** the phase is skipped with a journaled reason and the turn continues

#### Scenario: Acceptance on a later attempt completes the phase
- **WHEN** the gate rejects the first attempts and accepts a later one within the maximum
- **THEN** the phase completes with the attempt count recorded

### Requirement: State threading without mutation
The loop SHALL thread state through the phases — each phase evaluates and applies against the state left by the previous phase — and SHALL return the resulting state. The caller's input state SHALL NOT be mutated.

#### Scenario: Phases see prior phases' effects
- **WHEN** phase one adds gold and phase two requires gold above a threshold
- **THEN** phase two's preconditions are evaluated against the state after phase one

#### Scenario: Input state is untouched
- **WHEN** a turn runs
- **THEN** the caller's state object is deeply equal before and after

### Requirement: Replay reproduces live play
The loop SHALL apply state changes through exported, pure delta-application functions that games also use in their reducers, so that folding the journaled events from the turn's initial state re-materializes exactly the state the loop returned — replay is re-materialization of recorded facts, never re-simulation.

#### Scenario: Folding the journal equals the live result
- **WHEN** the turn's journaled state-delta events are folded from the initial state using the exported reducer
- **THEN** the resulting state deeply equals the state the loop returned

### Requirement: Typed errors at the boundary
Invalid loop configuration — a bad journal, a bad gate, a non-positive attempt maximum — and invalid turn requests — a non-positive turn number, an empty or malformed phase list, a state that is not a plain JSON object — SHALL fail with a single typed error carrying a stable code, before anything is journaled. Loop configuration SHALL be validated synchronously at construction; invalid turn requests SHALL reject the promise `runTurn` returns.

#### Scenario: Invalid configuration rejected at construction
- **WHEN** a loop is created with a bad journal, a bad gate, or a non-positive attempt maximum
- **THEN** creation fails with a typed error

#### Scenario: Invalid turn requests rejected before journaling
- **WHEN** `runTurn` is called with a non-positive turn number, a malformed phase list, or a non-object state
- **THEN** the returned promise rejects with a typed error and nothing is journaled
