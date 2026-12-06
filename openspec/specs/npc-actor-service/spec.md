# npc-actor-service Specification

## Purpose

NPC behavior through the ContentProposal pipeline: the second Layer 1 content service, a stateless per-NPC adapter that turns LLM output into behavior proposals — dialogue, actions, mechanical effects — for the validation gate, declining on every LLM failure, reporting degradation where the judgment lives, and gaining no engine authority over state or outcomes.

## Requirements

### Requirement: One completion per attempt, candidate or decline
The NPC actor SHALL be a proposal source for the turn loop: one invocation makes exactly one completion call and resolves to either the extracted candidate value, for the validation gate to evaluate, or to no proposal, declining the attempt. The actor SHALL NOT retry within an invocation; retries belong to the turn loop.

#### Scenario: Valid JSON yields a candidate
- **WHEN** the completion returns text containing a JSON object
- **THEN** the actor resolves with that object as the candidate

#### Scenario: A failed completion declines
- **WHEN** the completion fails, is refused, or contains no JSON object
- **THEN** the actor resolves to no proposal and the attempt is declined

### Requirement: One actor per NPC; the dossier is configuration
The actor SHALL serve the single NPC named by its configuration: the game supplies the NPC's dossier as actor configuration, and the actor SHALL take no NPC identity from the proposal request. A game with several NPCs SHALL create one actor per NPC and route the turn loop's per-phase requests to them.

#### Scenario: Each NPC speaks with its own persona
- **WHEN** two actors configured with different dossiers serve the same request
- **THEN** each completion's system prompt carries its own dossier and not the other's

#### Scenario: The request names no NPC
- **WHEN** a proposal request arrives carrying only turn, phase, state, attempt, and previous reasons
- **THEN** the actor serves it with its configured dossier alone

#### Scenario: Dynamic NPC facts travel as state
- **WHEN** the game tracks an NPC's current disposition in game state
- **THEN** it reaches the prompt through the request's state JSON, never through actor memory

### Requirement: The dossier is opaque to the engine
The dossier SHALL be opaque to the engine: the actor SHALL place it in the system prompt without interpreting it.

#### Scenario: The dossier is carried verbatim
- **WHEN** a dossier is supplied
- **THEN** the actor places its text in the system prompt without parsing, restructuring, or judging it

### Requirement: The actor owns no state and adjudicates nothing
The actor SHALL keep no memory between invocations, write nothing to the journal, and never validate, accept, reject, or apply content: the candidate's only destination is the validation gate, reached through the turn loop.

#### Scenario: Invocations are independent
- **WHEN** the actor serves two identical requests
- **THEN** both completions carry identical prompts, with no drift between calls

#### Scenario: The actor journals nothing
- **WHEN** a request completes, with a candidate or a decline
- **THEN** the journal gains no event from the actor itself

#### Scenario: The loop's gate decides
- **WHEN** a candidate is returned into the turn loop
- **THEN** the loop's validation gate evaluates it, and only an accepted candidate's effects are applied and journaled

### Requirement: System prompt: world voice, dossier persona, engine blocks
The actor SHALL build the system prompt from the game-supplied world voice, the configured dossier persona, an engine-owned behavior-framing block — the LLM proposes what the NPC says and attempts, and the engine validates and bounds every effect — and the engine-owned JSON contract describing the ContentProposal schema.

#### Scenario: System prompt carries voice, persona, framing, and contract
- **WHEN** a request is served
- **THEN** the system prompt contains the game's world voice, the NPC's dossier, the engine's behavior framing, and the engine's shared JSON contract for the proposal schema

### Requirement: User prompt: directive, state, feedback
The user prompt SHALL carry the game-supplied behavior directive for the request, the current game state as JSON, and — when the request carries previous rejection reasons — those reasons as feedback demanding a different proposal.

#### Scenario: User prompt carries directive and state
- **WHEN** a request is served
- **THEN** the user prompt contains the game's behavior directive for that request and the current state as JSON

#### Scenario: Retries carry the previous rejection reasons
- **WHEN** a request arrives with previous rejection reasons
- **THEN** the user prompt lists those reasons as feedback to propose differently

### Requirement: Failures decline; transport failure reports llm_down
A transport failure, a refusal, or unparseable output SHALL decline the attempt and SHALL NOT throw. A transport failure SHALL additionally report the canonical `llm_down` trigger, with detail, to the degradation tracker configured on the actor, if one is supplied. A refusal SHALL NOT be reported as degradation.

#### Scenario: Transport failure declines and reports llm_down
- **WHEN** the client resolves a transport failure
- **THEN** the actor declines and the tracker is told `llm_down` with a detail

#### Scenario: A refusal declines without degradation
- **WHEN** the completion is a refusal with no JSON object
- **THEN** the actor declines and the tracker is not told

#### Scenario: Unparseable output declines without degradation
- **WHEN** the completion contains no JSON object and is not a refusal
- **THEN** the actor declines and the tracker is not told

#### Scenario: Without a tracker the actor still declines
- **WHEN** no degradation tracker is configured and the client fails
- **THEN** the actor declines without throwing

### Requirement: The gate is the sanitizer
The actor SHALL pass the extracted value through unmodified — no normalization, no field repair, no pre-validation — so the validation gate's complete reasons drive the retry feedback.

#### Scenario: A near-miss candidate is returned as-is
- **WHEN** the completion's JSON object is missing a required field
- **THEN** the actor returns it unmodified, the gate rejects it with the schema's reasons, and the retry prompt carries those reasons

### Requirement: Injectable client, offline-testable
The actor SHALL take its LLM client through configuration, behind the llm-client interface, and SHALL forward optional maximum-token and temperature settings from its configuration to each completion. Every actor behavior SHALL be exercisable with an in-memory fake client, without network access.

#### Scenario: The full path runs against a fake client
- **WHEN** an actor is configured with an in-memory fake client
- **THEN** every actor behavior is exercised offline, with no network access

#### Scenario: Completion options are forwarded
- **WHEN** the actor is configured with maximum tokens or a temperature
- **THEN** each completion call carries those settings

### Requirement: Typed errors at the boundary
Invalid actor configuration — a missing or malformed client, dossier, or prompts — SHALL fail construction with a typed error carrying a stable code. An invocation SHALL otherwise never throw, whatever the client resolves or rejects: a client rejection SHALL be treated as a transport failure.

#### Scenario: Invalid configuration rejected at construction
- **WHEN** an actor is created without a client, without a dossier, or without prompts
- **THEN** construction fails with a typed error carrying a stable code

#### Scenario: A rejecting client declines
- **WHEN** the client's promise rejects
- **THEN** the actor treats it as a transport failure — declining, and reporting `llm_down` when a tracker is configured — and never throws
