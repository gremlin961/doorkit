# llm-client Specification

## Purpose

The shared LLM seam for Layer 1 content services: a transport-only client interface, an OpenAI-compatible adapter configured from environment variables, and pure JSON-extraction and refusal-detection utilities — everything the Narrator, NPC Actor, and Scribe need to reach any OpenAI-compatible endpoint while the engine keeps its authority over content.

## Requirements

### Requirement: Transport-only client interface
The LLM client SHALL be injectable behind an interface whose single operation sends a system prompt and a user prompt, with optional maximum-token and temperature settings, and SHALL resolve to either the completion text or a structured failure naming its kind — an HTTP error, a network error, or empty content — with detail. The client SHALL NOT parse JSON, detect refusals, retry, or throw on transport failures.

#### Scenario: A completion resolves with text
- **WHEN** the endpoint returns a completion
- **THEN** the client resolves with the completion text

#### Scenario: Transport failures are structured results, not throws
- **WHEN** the endpoint returns an HTTP error, the connection fails, or the content is empty
- **THEN** the client resolves with a failure carrying the matching kind and a detail, and does not throw

#### Scenario: The client does not parse or judge
- **WHEN** the endpoint returns prose, garbage, or a refusal
- **THEN** the client resolves with that text verbatim, leaving interpretation to callers

### Requirement: Env-driven configuration
A factory SHALL build a client from the environment variables `LLM_BASE_URL`, `LLM_API_KEY`, and `LLM_MODEL`, trimming trailing slashes from the base URL. When any variable is missing or empty, construction SHALL fail with a typed error naming every missing variable, before any network use.

#### Scenario: All variables present builds a client
- **WHEN** the three variables are set
- **THEN** the factory returns a client configured with the trimmed base URL, the key, and the model

#### Scenario: Missing variables fail construction
- **WHEN** one or more variables are missing or empty
- **THEN** construction fails with a typed error naming every missing variable

### Requirement: OpenAI-compatible request shape
The HTTP adapter SHALL POST to `<base-url>/chat/completions` with the model, the system and user messages, and a JSON-object response format, and SHALL send the API key only in the Authorization header. A non-2xx response SHALL resolve to an HTTP failure carrying the status; a connection failure SHALL resolve to a network failure; absent content SHALL resolve to an empty-content failure.

#### Scenario: The request carries model, messages, format, and key
- **WHEN** a completion is requested
- **THEN** the request posts to the chat-completions path with the model and messages, requests JSON-object output, and carries the key only in the Authorization header

#### Scenario: HTTP, network, and empty failures map to kinds
- **WHEN** the endpoint answers non-2xx, the connection fails, or the content is absent
- **THEN** the failure kind is HTTP, network, or empty respectively, each with detail

### Requirement: Robust JSON extraction
A pure extraction function SHALL return the first JSON object in a completion text, tolerating reasoning blocks, code fences, and surrounding prose — trying a direct parse, then a balanced-brace scan — and SHALL report absence, not an error, when no JSON object can be extracted.

#### Scenario: Plain and wrapped JSON are extracted
- **WHEN** the text is a JSON object, or carries one inside a reasoning block, a code fence, or surrounding prose
- **THEN** extraction returns that object

#### Scenario: No JSON reports absence
- **WHEN** the text contains no JSON object
- **THEN** extraction reports absence without throwing

### Requirement: Refusal detection
A pure predicate SHALL report whether a completion text is a model refusal, for callers to consult when extraction found no JSON; it SHALL be a text check only and SHALL NOT treat ordinary prose as a refusal.

#### Scenario: Refusals are detected
- **WHEN** the text declines the request in first person, such as "I can't help with that"
- **THEN** the predicate reports a refusal

#### Scenario: Ordinary prose is not a refusal
- **WHEN** the text is ordinary narrative prose without a refusal
- **THEN** the predicate does not report a refusal

### Requirement: Typed errors at the boundary
Invalid client configuration — a missing environment variable, a non-string base URL, key, or model, or a non-positive timeout — SHALL fail construction with a typed error carrying a stable code. The completion operation SHALL otherwise never throw, whatever the network does.

#### Scenario: Invalid configuration rejected at construction
- **WHEN** a client is created with a non-string model or a non-positive timeout
- **THEN** construction fails with a typed error carrying a stable code

#### Scenario: Completion never throws
- **WHEN** the completion operation runs against any endpoint behavior
- **THEN** it resolves to text or a structured failure and never throws
