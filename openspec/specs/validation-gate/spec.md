# validation-gate Specification

## Purpose

The engine's checkpoint before adjudication: every proposal — LLM-emitted or seed-bank-frozen — is validated against the schema, bounded by configured caps, and checked for game legality against current state, and every accept/reject decision is journaled as a resolved fact with complete reasons.

## Requirements

### Requirement: The gate decides before adjudication
The gate SHALL evaluate a proposal against the current game state and return a decision: accepted, with the validated proposal, or rejected, with non-empty reasons. Acceptance SHALL require that the proposal passes schema validation, satisfies all configured caps, and meets every precondition.

#### Scenario: A legal proposal is accepted
- **WHEN** a structurally valid proposal within caps whose preconditions all hold is evaluated
- **THEN** the decision is accepted and carries the validated proposal

#### Scenario: Any failure rejects
- **WHEN** a proposal fails its schema validation, exceeds a configured cap, or has an unmet precondition
- **THEN** the decision is rejected with non-empty reasons

### Requirement: Schema validation comes first
The gate SHALL validate the proposal with the shared ContentProposal validator before any other check; a structurally invalid proposal SHALL be rejected with the validator's reasons, and its caps and preconditions SHALL NOT be evaluated.

#### Scenario: Invalid proposal rejected with schema reasons
- **WHEN** a proposal with a malformed tag and a missing narration is evaluated
- **THEN** the decision is rejected and the reasons are exactly the schema validator's reasons

#### Scenario: Non-object proposals are rejected, not errors
- **WHEN** the proposal value is `null`, a number, a string, or another non-object
- **THEN** the decision is rejected with the schema's reason, and evaluation does not throw

### Requirement: Game legality via preconditions
The gate SHALL evaluate every precondition against the supplied game state through a generic dot-path accessor, and all preconditions SHALL hold for acceptance. Comparison ops compare the state value at the path with the condition's value; existence ops test presence. A condition that cannot be evaluated SHALL fail the proposal with a reason identifying the precondition.

#### Scenario: Met preconditions accept
- **WHEN** a proposal requires `gold gte 50` and the state has `gold: 75`
- **THEN** the precondition holds

#### Scenario: Unmet precondition rejects with a reason naming it
- **WHEN** a proposal requires `gold gte 50` and the state has `gold: 25`
- **THEN** the decision is rejected with a reason identifying that precondition

#### Scenario: Missing path fails a comparison
- **WHEN** a proposal requires `gold gte 50` and the state has no `gold`
- **THEN** the decision is rejected with a reason identifying the precondition and the missing path

#### Scenario: Ordering compares numbers only
- **WHEN** an ordering precondition's state value or operand is not a number
- **THEN** the decision is rejected with a reason identifying the precondition

#### Scenario: Existence ops test presence
- **WHEN** a proposal requires `metWizard exists` and the state defines `metWizard`, or requires `metWizard missing` and it does not
- **THEN** the precondition holds

### Requirement: Caps bound proposals
The gate SHALL enforce configured caps — maximum narration length, maximum tag count, maximum precondition count, and maximum effect count — rejecting proposals that exceed any of them with reasons naming the cap. Unset caps SHALL constrain nothing.

#### Scenario: Over-cap proposal rejected
- **WHEN** a proposal's narration exceeds the configured maximum narration length
- **THEN** the decision is rejected with a reason naming the narration cap

#### Scenario: Unset caps constrain nothing
- **WHEN** no caps are configured and a proposal has many tags, preconditions, and effects
- **THEN** caps cause no rejection

### Requirement: Every decision is a journaled fact
Each evaluation SHALL append exactly one journal event: acceptance appends `content.accepted` carrying the proposal; rejection appends `content.rejected` carrying the proposal and the non-empty reasons. When a rejected value is not a JSON-compatible plain object, the event SHALL carry a JSON-safe evidence wrapper instead of the raw value. An optional caller request label SHALL be recorded with the decision when supplied.

#### Scenario: Acceptance journaled
- **WHEN** a proposal is accepted
- **THEN** the journal contains a `content.accepted` event carrying that proposal

#### Scenario: Rejection journaled with reasons
- **WHEN** a proposal is rejected
- **THEN** the journal contains a `content.rejected` event carrying the proposal and the decision's reasons

#### Scenario: Non-object rejection journaled safely
- **WHEN** a rejected proposal value is not a JSON-compatible plain object
- **THEN** the journaled event carries a JSON-safe evidence wrapper and still passes the journal's validation

### Requirement: The gate never mutates state
Evaluation SHALL read game state only: preconditions are evaluated against the state as given, and the gate SHALL NOT apply effects or otherwise change it. Applying accepted effects is adjudication, which belongs to the turn loop.

#### Scenario: Evaluation leaves state untouched
- **WHEN** a proposal with effects is evaluated against a state object
- **THEN** the state is deeply equal before and after the evaluation

### Requirement: Deterministic decisions
Evaluating the same proposal against the same state with the same configuration SHALL produce the same decision and the same reasons, in the same order, on every evaluation.

#### Scenario: Repeated evaluation agrees
- **WHEN** the same proposal is evaluated twice against the same state
- **THEN** both decisions carry the same acceptance and identical reasons

### Requirement: Typed errors at the boundary
Invalid gate configuration — caps that are not non-negative integers — SHALL fail gate creation with a typed error carrying a stable code, and evaluating against a state that is not a JSON object SHALL fail with a typed error; `evaluate` SHALL otherwise never throw, whatever proposal value it is handed.

#### Scenario: Invalid caps rejected at construction
- **WHEN** a gate is created with a negative or non-integer cap
- **THEN** creation fails with a typed error naming the cap

#### Scenario: Non-object state fails evaluation
- **WHEN** `evaluate` is called with a state that is not a JSON object
- **THEN** the call fails with a typed error and nothing is journaled

### Requirement: Effects must be applicable to current state
The gate SHALL check, as part of game legality, that every effect of a proposal can be applied to the current state: a `set` effect SHALL be applicable when every intermediate segment of its path is absent or a plain object; an `add` effect SHALL additionally require an existing finite number at the path. A proposal with an inapplicable effect SHALL be rejected with a reason naming the effect and the problem.

#### Scenario: Add to a missing path rejects
- **WHEN** a proposal adds to a path the state does not define
- **THEN** the decision is rejected with a reason naming the effect and the missing path

#### Scenario: Add to a non-number rejects
- **WHEN** a proposal adds to a path whose state value is not a finite number
- **THEN** the decision is rejected with a reason naming the effect

#### Scenario: Set into absent intermediates accepts
- **WHEN** a proposal sets a path whose intermediates are absent from the state
- **THEN** the effect is applicable and the proposal may be accepted

#### Scenario: Set into a non-object intermediate rejects
- **WHEN** a proposal sets a path that crosses a non-object state value
- **THEN** the decision is rejected with a reason naming the effect

#### Scenario: Inapplicability accumulates with other failures
- **WHEN** a proposal has both an unmet precondition and an inapplicable effect
- **THEN** the rejection lists both reasons
