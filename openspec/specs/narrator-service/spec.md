# narrator-service Specification

## Purpose

Narration through the ContentProposal pipeline: the first Layer 1 content service, a stateless adapter that turns LLM output into proposal candidates for the validation gate — declining on every LLM failure, reporting degradation where the judgment lives, and gaining no engine authority over state or outcomes.

## Requirements

### Requirement: One completion per attempt, candidate or decline
The narrator SHALL be a proposal source for the turn loop: one invocation makes exactly one completion call and resolves to either the extracted candidate value, for the validation gate to evaluate, or to no proposal, declining the attempt. The narrator SHALL NOT retry within an invocation; retries belong to the turn loop.

#### Scenario: Valid JSON yields a candidate
- **WHEN** the completion returns text containing a JSON object
- **THEN** the narrator resolves with that object as the candidate

#### Scenario: A failed completion declines
- **WHEN** the completion fails, is refused, or contains no JSON object
- **THEN** the narrator resolves to no proposal and the attempt is declined

### Requirement: The narrator owns no state and adjudicates nothing
The narrator SHALL keep no memory between invocations, write nothing to the journal, and never validate, accept, reject, or apply content: the candidate's only destination is the validation gate, reached through the turn loop.

#### Scenario: Invocations are independent
- **WHEN** the narrator serves two identical requests
- **THEN** both completions carry identical prompts, with no drift between calls

#### Scenario: The narrator journals nothing
- **WHEN** a request completes, with a candidate or a decline
- **THEN** the journal gains no event from the narrator itself

#### Scenario: The loop's gate decides
- **WHEN** a candidate is returned into the turn loop
- **THEN** the loop's validation gate evaluates it, and only an accepted candidate's effects are applied and journaled

### Requirement: Prompt assembly: game voice, engine contract, state, feedback
The narrator SHALL build the system prompt from the game-supplied system prompt plus an engine-owned JSON contract describing the ContentProposal schema, and the user prompt from the game-supplied directive for the request, the current game state as JSON, and — when the request carries previous rejection reasons — those reasons as feedback demanding a different proposal.

#### Scenario: System prompt carries voice and contract
- **WHEN** a request is served
- **THEN** the system prompt contains the game's system prompt and the engine's JSON contract for the proposal schema

#### Scenario: User prompt carries directive and state
- **WHEN** a request is served
- **THEN** the user prompt contains the game's directive for that request and the current state as JSON

#### Scenario: Retries carry the previous rejection reasons
- **WHEN** a request arrives with previous rejection reasons
- **THEN** the user prompt lists those reasons as feedback to propose differently

### Requirement: Failures decline; transport failure reports llm_down
A transport failure, a refusal, or unparseable output SHALL decline the attempt and SHALL NOT throw. A transport failure SHALL additionally report the canonical `llm_down` trigger, with detail, to the degradation tracker configured on the narrator, if one is supplied. A refusal SHALL NOT be reported as degradation.

#### Scenario: Transport failure declines and reports llm_down
- **WHEN** the client resolves a transport failure
- **THEN** the narrator declines and the tracker is told `llm_down` with a detail

#### Scenario: A refusal declines without degradation
- **WHEN** the completion is a refusal with no JSON object
- **THEN** the narrator declines and the tracker is not told

#### Scenario: Unparseable output declines without degradation
- **WHEN** the completion contains no JSON object and is not a refusal
- **THEN** the narrator declines and the tracker is not told

#### Scenario: Without a tracker the narrator still declines
- **WHEN** no degradation tracker is configured and the client fails
- **THEN** the narrator declines without throwing

### Requirement: The gate is the sanitizer
The narrator SHALL pass the extracted value through unmodified — no normalization, no field repair, no pre-validation — so the validation gate's complete reasons drive the retry feedback.

#### Scenario: A near-miss candidate is returned as-is
- **WHEN** the completion's JSON object is missing a required field
- **THEN** the narrator returns it unmodified, the gate rejects it with the schema's reasons, and the retry prompt carries those reasons

### Requirement: Injectable client, offline-testable
The narrator SHALL take its LLM client through configuration, behind the llm-client interface, and SHALL forward optional maximum-token and temperature settings from its configuration to each completion. Every narrator behavior SHALL be exercisable with an in-memory fake client, without network access.

#### Scenario: The full path runs against a fake client
- **WHEN** a narrator is configured with an in-memory fake client
- **THEN** every narrator behavior is exercised offline, with no network access

#### Scenario: Completion options are forwarded
- **WHEN** the narrator is configured with maximum tokens or a temperature
- **THEN** each completion call carries those settings

### Requirement: Typed errors at the boundary
Invalid narrator configuration — a missing or malformed client or prompts — SHALL fail construction with a typed error carrying a stable code. An invocation SHALL otherwise never throw, whatever the client resolves or rejects: a client rejection SHALL be treated as a transport failure.

#### Scenario: Invalid configuration rejected at construction
- **WHEN** a narrator is created without a client or without prompts
- **THEN** construction fails with a typed error carrying a stable code

#### Scenario: A rejecting client declines
- **WHEN** the client's promise rejects
- **THEN** the narrator treats it as a transport failure — declining, and reporting `llm_down` when a tracker is configured — and never throws
