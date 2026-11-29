# degraded-mode Specification

## Purpose

Degraded mode — the LLM down, the budget broke, three strikes — as a first-class game state the player sees, never an error path. This capability owns the degradation tracker: triggers are reported by callers (Layer 1 services and games), never detected, so Layer 0 stays deterministic and offline; every transition is a `degraded.entered` / `degraded.exited` journal fact; the status is queryable state that games compose into player-visible view-models and that initializes from the journal on resume; and replay re-materializes degraded status through a tolerant fold, so a replayed session shows the player the same degradation live play saw.

## Requirements

### Requirement: Degradation is reported, never detected

The degradation tracker SHALL record only what callers report; it SHALL perform no I/O, no probing, and no detection of any kind, so Layer 0 remains deterministic and offline. Triggers SHALL be non-empty strings recorded verbatim; the canonical triggers `llm_down`, `budget_exhausted`, and `three_strikes` SHALL be exported constants.

#### Scenario: Reporting a trigger degrades

- **WHEN** a tracker is told `llm_down`
- **THEN** its status becomes degraded with that trigger and a `degraded.entered` event is journaled

#### Scenario: Custom triggers are recorded verbatim

- **WHEN** a game reports a trigger that is not one of the canonical three
- **THEN** the trigger is recorded verbatim in the event and the status

### Requirement: Transitions are journal facts

Entering degraded mode SHALL journal a `degraded.entered` event carrying the trigger and, when supplied, a non-empty detail. Resuming SHALL journal a `degraded.exited` event. Resuming while not degraded SHALL journal nothing. Reporting while already degraded SHALL journal another `degraded.entered` event, and the status SHALL reflect the most recent trigger.

#### Scenario: Entering journals a fact

- **WHEN** a tracker is told `budget_exhausted` with a detail
- **THEN** the journal contains a `degraded.entered` event carrying both

#### Scenario: Resuming journals a fact

- **WHEN** a degraded tracker resumes
- **THEN** the journal contains a `degraded.exited` event and the status is normal

#### Scenario: Resume while normal is a no-op

- **WHEN** a tracker that is not degraded resumes
- **THEN** nothing is journaled and the status stays normal

#### Scenario: Reporting while degraded records the new trigger

- **WHEN** a degraded tracker is told `three_strikes` after `llm_down`
- **THEN** a second `degraded.entered` event is journaled and the status names `three_strikes`

### Requirement: Status is first-class and queryable

The tracker SHALL expose its status — degraded or not, with the latest trigger and detail — as queryable state that games compose into player-visible view-models. A tracker created over a journal that already contains degraded events SHALL initialize its status from those events.

#### Scenario: Status initializes from the journal

- **WHEN** a tracker is created over a journal that already records degraded mode
- **THEN** its initial status matches the recorded events

#### Scenario: Status carries trigger and detail

- **WHEN** a tracker is told `budget_exhausted` with a detail
- **THEN** the status is degraded and carries both the trigger and the detail

### Requirement: Replay re-materializes degraded status

The tracker SHALL expose a pure, tolerant fold — `applyDegradedEvent` — that games compose into their reducers, so folding the journal's degraded events from a normal status reproduces exactly the live status. Events of other types and malformed payloads SHALL leave the status unchanged.

#### Scenario: Folding the journal equals live status

- **WHEN** a session's degraded events are folded from a normal status using the exported fold
- **THEN** the result deeply equals the tracker's live status

#### Scenario: Foreign and malformed events are tolerated

- **WHEN** the fold receives an event of another type or a malformed payload
- **THEN** the status is unchanged

### Requirement: Typed errors at the boundary

Invalid tracker configuration — a value that is not a DoorKit event journal — SHALL fail at construction with a typed error carrying a stable code, journaling nothing. An empty or non-string trigger, or an empty or non-string detail, SHALL fail with a typed error before anything is journaled. Degradation itself SHALL never throw: reporting and resuming with valid shapes are normal outcomes.

#### Scenario: Invalid configuration rejected at construction

- **WHEN** a tracker is created with a value that is not a DoorKit event journal
- **THEN** creation fails with a typed error and nothing is journaled

#### Scenario: Invalid triggers rejected before journaling

- **WHEN** a tracker is told an empty trigger, or given an empty detail
- **THEN** the call fails with a typed error and nothing is journaled
