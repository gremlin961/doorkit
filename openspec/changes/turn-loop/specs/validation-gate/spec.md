# Spec Delta

## ADDED Requirements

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
