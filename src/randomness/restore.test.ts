/**
 * Tests for deterministic resume: a service created against a journal
 * holding prior draws continues each bank exactly where the session
 * stopped, verifies the recorded outcomes reproduce under the seed, and
 * ignores foreign `dice.rolled` events.
 */
import { describe, expect, it } from 'vitest';
import {
  createJournal,
  deserialize,
  DICE_ROLLED,
  serialize,
} from '../journal/index.js';
import { RandomnessError } from './errors.js';
import { createRandomness } from './service.js';

function captureRandomnessError(fn: () => unknown): RandomnessError {
  try {
    fn();
  } catch (error) {
    if (error instanceof RandomnessError) {
      return error;
    }
    throw error;
  }
  throw new Error('expected the call to throw RandomnessError');
}

/** A draw script exercising every primitive across several banks. */
function drawScript(service: ReturnType<typeof createRandomness>): unknown[] {
  return [
    service.rollDice(2, 6, { bank: 'combat', request: 'opening volley' }).rolls,
    service.intInclusive(1, 20, { bank: 'combat' }),
    service.pick(['goblin', 'orc', 'troll'], { bank: 'encounters' }),
    service.shuffle([1, 2, 3, 4, 5], { bank: 'deck' }),
    service.rollDice(1, 100, { bank: 'weather' }).total,
    service.intInclusive(0, 9, { bank: 'weather' }),
  ];
}

describe('resume', () => {
  it('continues each bank exactly as if the session had never stopped', () => {
    // Reference run: the same four setup draws followed by the full script.
    const reference = createRandomness({ seed: 'session-1', journal: createJournal() });
    reference.rollDice(2, 6, { bank: 'combat', request: 'opening volley' });
    reference.intInclusive(1, 20, { bank: 'combat' });
    reference.pick(['goblin', 'orc', 'troll'], { bank: 'encounters' });
    reference.shuffle([1, 2, 3, 4, 5], { bank: 'deck' });
    const expected = drawScript(reference);

    // Interrupted run: four draws, then resume from the same journal and
    // run the full script — which continues the streams rather than
    // repeating the setup draws.
    const journal = createJournal();
    const first = createRandomness({ seed: 'session-1', journal });
    first.rollDice(2, 6, { bank: 'combat', request: 'opening volley' });
    first.intInclusive(1, 20, { bank: 'combat' });
    first.pick(['goblin', 'orc', 'troll'], { bank: 'encounters' });
    first.shuffle([1, 2, 3, 4, 5], { bank: 'deck' });

    const resumed = createRandomness({ seed: 'session-1', journal });
    expect(drawScript(resumed)).toEqual(expected);
  });

  it('resumes across a serialize/deserialize round trip', () => {
    // Reference run: the same draws plus the post-save draw.
    const reference = createRandomness({ seed: 'persisted', journal: createJournal() });
    reference.rollDice(3, 6, { bank: 'combat' });
    reference.shuffle(['a', 'b', 'c', 'd'], { bank: 'deck' });
    reference.rollDice(1, 6, { bank: 'combat' });
    const expected = reference.rollDice(1, 6, { bank: 'combat' }).rolls;

    // Interrupted run, saved and loaded through the journal's JSON format.
    const journal = createJournal();
    const first = createRandomness({ seed: 'persisted', journal });
    first.rollDice(3, 6, { bank: 'combat' });
    first.shuffle(['a', 'b', 'c', 'd'], { bank: 'deck' });
    first.rollDice(1, 6, { bank: 'combat' });

    const restored = deserialize(serialize(journal));
    const second = createRandomness({ seed: 'persisted', journal: restored });
    expect(second.rollDice(1, 6, { bank: 'combat' }).rolls).toEqual(expected);
  });

  it('a fresh journal starts every bank from position zero', () => {
    const fresh = createRandomness({ seed: 'session-1', journal: createJournal() });
    const resumedEmpty = createRandomness({ seed: 'session-1', journal: createJournal() });
    expect(fresh.rollDice(2, 6, { bank: 'combat' }).rolls).toEqual(
      resumedEmpty.rollDice(2, 6, { bank: 'combat' }).rolls,
    );
  });

  it('detects a wrong seed with REPLAY_MISMATCH', () => {
    const journal = createJournal();
    const first = createRandomness({ seed: 'session-1', journal });
    first.rollDice(2, 6, { bank: 'combat' });
    const error = captureRandomnessError(() =>
      createRandomness({ seed: 'session-2', journal }),
    );
    expect(error.code).toBe('REPLAY_MISMATCH');
    expect(error.message).toContain('combat');
  });

  it('detects tampered outcome values with REPLAY_MISMATCH', () => {
    // A hand-built record whose rolls cannot reproduce under any run.
    const journal = createJournal();
    journal.append(DICE_ROLLED, {
      kind: 'dice',
      bank: 'combat',
      count: 1,
      sides: 6,
      rolls: [999],
    });
    const error = captureRandomnessError(() => createRandomness({ seed: 'session-1', journal }));
    expect(error.code).toBe('REPLAY_MISMATCH');
  });

  it('ignores foreign dice.rolled events without the draw-record shape', () => {
    const journal = createJournal();
    // A game recording an external d20 result by hand: no kind, no bank.
    journal.append(DICE_ROLLED, { rolls: [20], source: 'tabletop' });
    const service = createRandomness({ seed: 'session-1', journal });
    // The foreign event did not shift the stream.
    const reference = createRandomness({ seed: 'session-1', journal: createJournal() });
    expect(service.rollDice(2, 6, { bank: 'combat' }).rolls).toEqual(
      reference.rollDice(2, 6, { bank: 'combat' }).rolls,
    );
  });

  it('fails with BAD_DRAW_RECORD on a malformed draw record', () => {
    const journal = createJournal();
    journal.append(DICE_ROLLED, {
      kind: 'dice',
      bank: 'combat',
      count: 2,
      rolls: [3], // sides missing, rolls length != count
    });
    const error = captureRandomnessError(() => createRandomness({ seed: 'session-1', journal }));
    expect(error.code).toBe('BAD_DRAW_RECORD');
  });

  it('ignores unknown draw kinds as foreign events', () => {
    const journal = createJournal();
    journal.append(DICE_ROLLED, { kind: 'coinflip', bank: 'flip', rolls: [1] });
    const service = createRandomness({ seed: 'session-1', journal });
    const reference = createRandomness({ seed: 'session-1', journal: createJournal() });
    expect(service.rollDice(2, 6, { bank: 'combat' }).rolls).toEqual(
      reference.rollDice(2, 6, { bank: 'combat' }).rolls,
    );
  });

  it('resumes correctly when banks are interleaved in the journal', () => {
    const journal = createJournal();
    const first = createRandomness({ seed: 'interleaved', journal });
    first.intInclusive(1, 10, { bank: 'a' });
    first.intInclusive(1, 10, { bank: 'b' });
    first.intInclusive(1, 10, { bank: 'a' });
    first.intInclusive(1, 10, { bank: 'b' });

    const resumed = createRandomness({ seed: 'interleaved', journal });
    const reference = createRandomness({ seed: 'interleaved', journal: createJournal() });
    // Reference: same four draws, then one more per bank.
    reference.intInclusive(1, 10, { bank: 'a' });
    reference.intInclusive(1, 10, { bank: 'b' });
    reference.intInclusive(1, 10, { bank: 'a' });
    reference.intInclusive(1, 10, { bank: 'b' });
    expect(resumed.intInclusive(1, 10, { bank: 'a' })).toBe(
      reference.intInclusive(1, 10, { bank: 'a' }),
    );
    expect(resumed.intInclusive(1, 10, { bank: 'b' })).toBe(
      reference.intInclusive(1, 10, { bank: 'b' }),
    );
  });
});
