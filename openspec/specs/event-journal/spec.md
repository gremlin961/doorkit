# event-journal Specification

## Purpose

Records every resolved fact of a game session — state deltas, dice results, content decisions, and rejected proposals with reasons — as typed, strictly ordered events in an append-only journal, so any session can be audited, saved, resumed, and re-materialized deterministically from the journal alone.

## Requirements

### Requirement: Append-only event storage
The journal SHALL store events append-only: once an event is recorded, the journal SHALL NOT change its content or position, and SHALL expose no operation that removes, replaces, or reorders recorded events.

#### Scenario: Appended events are stable
- **WHEN** events are appended and the journal is read afterwards
- **THEN** every previously recorded event is returned with identical content in identical order

#### Scenario: No rewrite path
- **WHEN** a consumer uses the journal API
- **THEN** the only way to add facts is append, and no API accepts a removal, replacement, or reorder of recorded events

### Requirement: Journal-assigned consecutive sequence numbers
The journal SHALL assign each appended event a consecutive sequence number starting at 1, in append order, and the consumer SHALL NOT supply the sequence number.

#### Scenario: Sequence numbers are assigned in append order
- **WHEN** three events are appended in order
- **THEN** they carry sequence numbers 1, 2, and 3 respectively

#### Scenario: Deserialization rejects broken sequences
- **WHEN** a serialized journal whose events have missing, duplicate, or non-consecutive sequence numbers is deserialized
- **THEN** deserialization fails with an error identifying the broken sequence

### Requirement: Typed events with validated payloads
The journal SHALL only record events whose type is registered in its event type registry and whose payload passes that type's registered validator; appends and deserialization SHALL reject unknown types and payloads failing validation. All payloads SHALL be JSON-compatible values.

#### Scenario: Valid append succeeds
- **WHEN** an event with a registered type and a payload passing the registered validator is appended
- **THEN** the journal records it and returns it with its assigned sequence number

#### Scenario: Unknown type rejected
- **WHEN** an event whose type is not registered is appended
- **THEN** the append fails with an error naming the unknown type

#### Scenario: Invalid payload rejected
- **WHEN** an event whose payload fails its type's registered validator is appended
- **THEN** the append fails with an error describing the validation failure

### Requirement: Core resolved-fact event types
The journal SHALL ship with registered event types covering the resolved-fact categories: a state-delta type, a dice-result type carrying the rolled values, a content-decision type for accepted content, and a rejected-proposal type carrying the proposal and at least one rejection reason.

#### Scenario: Rejected proposal journaled with reasons
- **WHEN** a rejected-proposal event is appended with a proposal payload and a non-empty list of reasons
- **THEN** the journal records it as a fact like any other event

#### Scenario: Rejection without reasons rejected
- **WHEN** a rejected-proposal event is appended with an empty reasons list
- **THEN** the append fails validation

#### Scenario: Dice result recorded as a fact
- **WHEN** a dice-result event is appended with rolled values
- **THEN** the journal records the rolled values exactly as given

### Requirement: Fold into current state
The journal SHALL fold its events, in sequence order, through a consumer-supplied pure reducer and an initial state to produce the current state, without mutating the journal.

#### Scenario: Events apply in sequence order
- **WHEN** a journal with multiple events is folded from an initial state
- **THEN** the reducer receives the events in ascending sequence order and the result reflects that order

#### Scenario: Fold does not disturb the journal
- **WHEN** a journal is folded twice with the same reducer and initial state
- **THEN** both folds produce deeply equal states and the journal's events are unchanged

### Requirement: Re-materialization from scratch
The journal SHALL re-materialize state from scratch by folding all recorded events from the initial state; the result SHALL be deeply equal to the state produced by incremental folding, and replay SHALL use only the recorded events and the initial state — never re-simulation.

#### Scenario: Replay equals incremental fold
- **WHEN** a journal that was built by appends is re-materialized from scratch
- **THEN** the resulting state deeply equals the state from folding the same journal incrementally

#### Scenario: Replay consumes only recorded facts
- **WHEN** a journal is re-materialized from scratch
- **THEN** the only inputs to the fold are the recorded events and the initial state

### Requirement: Deterministic fold guarantee
Folding the same journal SHALL always produce the same state. The journal SHALL NOT inject wall-clock time, ambient randomness, or environment-dependent values into recorded events or their ordering.

#### Scenario: Same journal, same state
- **WHEN** the same event sequence — the original journal, a serialized-then-deserialized copy, and a from-scratch re-materialization — is folded
- **THEN** all resulting states are deeply equal

#### Scenario: No nondeterministic envelope fields
- **WHEN** an event is appended
- **THEN** the stored event contains only its sequence number, type, and validated payload

### Requirement: JSON serialization and deserialization
The journal SHALL serialize to a versioned JSON document and deserialize from JSON such that a round trip preserves events exactly in content and order; deserialization SHALL validate the format version, sequence continuity, registered types, and payload validity, and SHALL fail with a precise error on invalid input.

#### Scenario: Round trip preserves events
- **WHEN** a journal with events of several types is serialized and deserialized
- **THEN** the deserialized journal's events deeply equal the original's, and folds of both produce deeply equal states

#### Scenario: Corrupt document rejected
- **WHEN** JSON that is not a valid journal document — wrong format marker, unsupported version, broken sequence, unknown type, or invalid payload — is deserialized
- **THEN** deserialization fails with an error identifying the specific problem

### Requirement: JSON file save and load
The journal SHALL save to and load from a plain JSON file as the fixed v1 persistence medium, such that a saved-and-loaded journal is equivalent to the original.

#### Scenario: Save and load round trip
- **WHEN** a journal is saved to a file and loaded back
- **THEN** the loaded journal's events deeply equal the original's and folds of both produce deeply equal states

#### Scenario: Missing file fails clearly
- **WHEN** a journal is loaded from a file path that does not exist
- **THEN** loading fails with an error identifying the missing file rather than returning an empty journal
