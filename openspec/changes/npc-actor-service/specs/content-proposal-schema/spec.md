# Spec Delta

## ADDED Requirements

### Requirement: One shared output-contract text
The engine SHALL own one canonical output-contract text describing the ContentProposal schema — tags, preconditions, narration, effects, and their rules — as part of this capability, and every LLM-facing content service SHALL carry that text in its prompts rather than authoring its own schema description, so no service can drift from the schema or from the other services.

#### Scenario: Services share one contract text
- **WHEN** two LLM-facing content services assemble their system prompts
- **THEN** both carry the same engine-owned contract text, not service-authored variants

#### Scenario: The contract describes the enforced schema
- **WHEN** the contract text describes a field, operator, or rule
- **THEN** it is the same field, operator, or rule the validator enforces
