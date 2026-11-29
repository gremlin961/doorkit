# Spec Delta

## MODIFIED Requirements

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

### Requirement: Typed errors at the boundary
Invalid loop configuration — a bad journal, a bad gate, a non-positive attempt maximum — and invalid turn requests — a non-positive turn number, an empty or malformed phase list, a state that is not a plain JSON object — SHALL fail with a single typed error carrying a stable code, before anything is journaled. Loop configuration SHALL be validated synchronously at construction; invalid turn requests SHALL reject the promise `runTurn` returns.

#### Scenario: Invalid configuration rejected at construction
- **WHEN** a loop is created with a bad journal, a bad gate, or a non-positive attempt maximum
- **THEN** creation fails with a typed error

#### Scenario: Invalid turn requests rejected before journaling
- **WHEN** `runTurn` is called with a non-positive turn number, a malformed phase list, or a non-object state
- **THEN** the returned promise rejects with a typed error and nothing is journaled
