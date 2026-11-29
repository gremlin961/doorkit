# randomness-service Specification

## Purpose

The engine's only source of randomness and outcomes: a seeded, deterministic Randomness Service with named seed banks, whose every draw is recorded to the event journal as a resolved fact, so outcomes are reproducible from the seed alone and sessions resume deterministically from the journal.

## Requirements

### Requirement: Sole source of outcomes
The Randomness Service SHALL be the engine's only source of randomness: every outcome it returns SHALL be derived exclusively from its seeded generators, and it SHALL NOT use ambient entropy such as `Math.random()`, the clock, or the environment. The service SHALL be constructed with an explicit seed.

#### Scenario: Same seed and draw sequence reproduce outcomes
- **WHEN** two services are created with the same seed against separate empty journals and make the same sequence of draws
- **THEN** every outcome is identical between the two services

#### Scenario: Different seeds diverge
- **WHEN** two services are created with different seeds and make the same sequence of draws
- **THEN** their outcomes differ

### Requirement: Named seed banks are independent streams
The service SHALL organize randomness into named banks. Each bank SHALL be an independent stream seeded deterministically from the session seed and the bank name, and draws on one bank SHALL NOT change any other bank's outcomes. A default bank SHALL be used when a draw names no bank.

#### Scenario: Banks do not interfere
- **WHEN** one run draws alternately on banks "a" and "b", and another run draws only on bank "a"
- **THEN** bank "a" produces identical outcomes in both runs

#### Scenario: Default bank
- **WHEN** a draw omits the bank name
- **THEN** it draws from the default bank and the recorded fact names that bank

### Requirement: Dice rolls
The service SHALL roll dice: `rollDice(count, sides)` returns `count` individual rolls, each uniformly distributed over 1..sides, together with their total. Non-integer arguments, count below 1, and sides below 2 SHALL be rejected.

#### Scenario: Roll bounds and total
- **WHEN** rollDice(2, 6) is called
- **THEN** the result contains exactly 2 rolls, each within 1..6, and a total equal to their sum

#### Scenario: Invalid dice arguments rejected
- **WHEN** rollDice is called with a count below 1, sides below 2, or non-integer count or sides
- **THEN** the call fails with a typed error and nothing is journaled

### Requirement: Range integers, picks, and shuffles
The service SHALL provide uniform primitives on the same banks: `intInclusive(min, max)` returning an integer in the closed range; `pick(items)` returning one item, recorded as its index; `shuffle(items)` returning a permutation of the items (Fisher–Yates), recorded as the permutation. Empty item arrays, inverted ranges, and non-integer range bounds SHALL be rejected.

#### Scenario: Integer within range
- **WHEN** intInclusive(1, 10) is called
- **THEN** the result is an integer between 1 and 10 inclusive

#### Scenario: Pick returns the item at the recorded index
- **WHEN** pick is called on a non-empty array
- **THEN** the returned element is the item at the index recorded in the journal

#### Scenario: Shuffle preserves elements
- **WHEN** shuffle is called on an array
- **THEN** the result contains exactly the original elements, and the recorded permutation maps each result position to an original index

#### Scenario: Empty items rejected
- **WHEN** pick or shuffle is called with an empty array
- **THEN** the call fails with a typed error and nothing is journaled

### Requirement: Unbiased bounded draws
Bounded draws — dice faces, range integers, pick indices, and shuffle indices — SHALL be unbiased across their range: the service SHALL derive them by rejection sampling over the generator's output rather than naive modulo, so no value in the range is systematically favored.

#### Scenario: Fixed-seed distribution is balanced
- **WHEN** a large, fixed number of d6 rolls is drawn from a fixed seed
- **THEN** each face appears within a loose balanced proportion of the rolls, and the assertion is deterministic because the seed is fixed

### Requirement: Every draw is a journaled fact
Every successful draw SHALL append exactly one `dice.rolled` event to the journal, recording the outcome values, the bank, the draw kind, and the draw shape needed to re-execute it (count and sides, the range, or the item count), plus the caller's optional request label. Failed calls SHALL journal nothing.

#### Scenario: Dice draw recorded
- **WHEN** rollDice(2, 6) succeeds on bank "combat"
- **THEN** the journal contains a `dice.rolled` event whose payload records the rolled values, the bank "combat", the kind "dice", the count 2, and the sides 6

#### Scenario: Rejected draw records nothing
- **WHEN** a draw call fails validation
- **THEN** the journal is unchanged

### Requirement: Deterministic resume from the journal
A service created with a seed and a journal containing prior draws SHALL position each bank after that bank's recorded draws by re-executing the recorded draw shapes, so subsequent draws continue each stream exactly as if the session had never stopped. Re-execution SHALL verify that the recorded outcomes reproduce under the seed, and a mismatch SHALL fail creation with a precise error. Journal events that are not service draw records SHALL be ignored.

#### Scenario: Session continues after resume
- **WHEN** a service is created against a journal holding prior draws and then makes a new draw on the same bank
- **THEN** the new outcome equals the outcome of the same uninterrupted draw sequence

#### Scenario: Wrong seed is detected
- **WHEN** a service is created with a seed that does not reproduce the journal's recorded draws
- **THEN** creation fails with an error identifying the replay mismatch

#### Scenario: Foreign dice events are ignored
- **WHEN** the journal contains a `dice.rolled` event that does not carry the service's draw-record shape
- **THEN** resume ignores it and positions the banks from the service's own recorded draws only

### Requirement: Typed validation errors
Invalid arguments — an invalid seed, an invalid bank name, an invalid count, sides, or range, or empty items — SHALL fail with a single typed error carrying a stable code, thrown before any randomness is consumed or any fact is journaled.

#### Scenario: Stable error codes
- **WHEN** each invalid-argument case is triggered
- **THEN** the thrown error carries that case's documented stable code
