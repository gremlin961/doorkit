# content-proposal-schema Specification

## Purpose

The single ContentProposal schema shared by LLM output and frozen seed-bank entries — tags, preconditions, narration, and mechanical effects — with pure structural validation that returns complete rejection reasons, so the engine can validate and bound everything the LLM proposes and every seed it ships.

## Requirements

### Requirement: One schema for both origins
The ContentProposal schema SHALL be the only proposal shape in DoorKit: a proposal originating from LLM output and a frozen seed-bank entry SHALL be validated by the same rules, and every frozen seed entry SHALL be a valid proposal verbatim.

#### Scenario: A seed validates as a proposal
- **WHEN** a frozen seed-bank entry — a proposal with tags, preconditions, narration, and effects — is validated
- **THEN** the same validator accepts it under the same rules as any LLM-emitted proposal

#### Scenario: Origin does not change validity
- **WHEN** the same proposal value is validated twice, regardless of where it came from
- **THEN** both validations produce the same result

### Requirement: Required fields and shape
A ContentProposal SHALL be a JSON object with: `tags` (a non-empty array of strings), `preconditions` (an array of condition objects), `narration` (a non-empty string), and `effects` (an array of effect objects); it MAY carry an `id` (a non-empty string). A value missing any required field, or carrying a field of the wrong type, SHALL be rejected. Unknown extra fields SHALL be rejected so the schema stays exact.

#### Scenario: Minimal valid proposal
- **WHEN** a proposal with one tag, one precondition, non-empty narration, and one effect is validated
- **THEN** validation succeeds

#### Scenario: Missing or mistyped field rejected
- **WHEN** a proposal lacks `narration`, has an empty `tags` array, or carries `effects` as a non-array
- **THEN** validation fails with a reason naming the field

#### Scenario: Unknown fields rejected
- **WHEN** a proposal carries a field outside the schema
- **THEN** validation fails naming the unknown field

### Requirement: Tags are kebab-case lookup keys
Every tag SHALL be a non-empty kebab-case string — lowercase letters, digits, and hyphens, with no leading or trailing hyphen — so seed-bank matching is deterministic.

#### Scenario: Valid tags accepted
- **WHEN** tags such as `combat`, `tavern`, and `goblin-ambush` are validated
- **THEN** they are accepted

#### Scenario: Malformed tags rejected
- **WHEN** a tag is empty, uppercase, contains spaces or underscores, or starts or ends with a hyphen
- **THEN** validation fails naming the offending tag

### Requirement: Preconditions are machine-checkable conditions
Each precondition SHALL be an object with a `path` (a non-empty dot path of identifier segments), an `op` drawn from `eq`, `ne`, `lt`, `lte`, `gt`, `gte`, `exists`, `missing`, and — for the comparison ops — a `value` that is a JSON-compatible value; `exists` and `missing` SHALL NOT carry a `value`.

#### Scenario: Comparison precondition accepted
- **WHEN** a precondition `{ path: "gold", op: "gte", value: 50 }` is validated
- **THEN** it is accepted

#### Scenario: Existence precondition accepted without a value
- **WHEN** a precondition `{ path: "metWizard", op: "exists" }` is validated
- **THEN** it is accepted

#### Scenario: Malformed preconditions rejected
- **WHEN** a precondition has an unknown op, an empty path, a comparison op without a `value`, or an `exists` op with a `value`
- **THEN** validation fails naming the precondition

### Requirement: Effects are ordered state operations
Each effect SHALL be an object with a `path` (a non-empty dot path of identifier segments), an `op` of `set` or `add`, and a `value` that is a JSON-compatible value. Effects SHALL be evaluated in their listed order.

#### Scenario: Set and add effects accepted
- **WHEN** effects `{ path: "hp", op: "add", value: -2 }` and `{ path: "location", op: "set", value: "tavern" }` are validated
- **THEN** they are accepted in their listed order

#### Scenario: Malformed effects rejected
- **WHEN** an effect has an unknown op, an empty path, or no `value`
- **THEN** validation fails naming the effect

### Requirement: Paths are dot paths of identifier segments
Every `path` in a precondition or effect SHALL be a non-empty dot-separated sequence of identifier segments (letters, digits, underscores; not starting with a digit), addressing game state generically.

#### Scenario: Valid paths accepted
- **WHEN** paths such as `hp`, `player.gold`, and `quest.stage` are validated
- **THEN** they are accepted

#### Scenario: Invalid paths rejected
- **WHEN** a path is empty, has an empty segment (`a..b`), or has a segment starting with a digit
- **THEN** validation fails naming the path

### Requirement: JSON-compatible by construction
Every part of a proposal — tags, preconditions, effects, and their values — SHALL be JSON-compatible, so a proposal can be recorded verbatim in the journal and stored in seed banks without conversion.

#### Scenario: Non-JSON values rejected
- **WHEN** a proposal carries a `value` that is a function, `undefined`, a `Date`, or another non-JSON value
- **THEN** validation fails naming the field

### Requirement: Validation returns complete reasons
Validating a proposal SHALL return a pure result — success, or failure with every violation listed as a reason — rather than throwing on the first problem, so rejections can be journaled completely and malformed LLM output debugged in one pass.

#### Scenario: All violations reported
- **WHEN** a proposal fails in several fields at once — a malformed tag, an unknown effect op, and a missing narration
- **THEN** the result lists a reason for each violation, and repeated validation of the same value produces the same reasons

#### Scenario: Valid proposal succeeds cleanly
- **WHEN** a well-formed proposal is validated
- **THEN** the result is success with no reasons

### Requirement: One shared output-contract text
The engine SHALL own one canonical output-contract text describing the ContentProposal schema — tags, preconditions, narration, effects, and their rules — as part of this capability, and every LLM-facing content service SHALL carry that text in its prompts rather than authoring its own schema description, so no service can drift from the schema or from the other services.

#### Scenario: Services share one contract text
- **WHEN** two LLM-facing content services assemble their system prompts
- **THEN** both carry the same engine-owned contract text, not service-authored variants

#### Scenario: The contract describes the enforced schema
- **WHEN** the contract text describes a field, operator, or rule
- **THEN** it is the same field, operator, or rule the validator enforces
