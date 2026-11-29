/**
 * Tests for the Randomness Service: determinism, bank independence, the
 * draw primitives' contracts, and the journaling contract — every
 * successful draw appends exactly one `dice.rolled` fact, failed calls
 * journal nothing.
 */
import { describe, expect, it } from 'vitest';
import { createJournal } from '../journal/index.js';
import type { Journal } from '../journal/index.js';
import { RandomnessError, type RandomnessErrorCode } from './errors.js';
import { createRandomness, DEFAULT_BANK } from './service.js';
import type { DrawRecord } from './types.js';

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

/** All dice.rolled payloads recorded by a journal, in order. */
function drawRecords(journal: Journal): DrawRecord[] {
  return journal.events
    .filter((event) => event.type === 'dice.rolled')
    .map((event) => event.payload as unknown as DrawRecord);
}

describe('determinism', () => {
  it('same seed and draw sequence reproduce outcomes exactly', () => {
    const draw = (service: ReturnType<typeof createRandomness>) => [
      service.rollDice(3, 6, { bank: 'combat' }).rolls,
      service.intInclusive(1, 20, { bank: 'combat' }),
      service.pick(['goblin', 'orc', 'troll'], { bank: 'encounters' }),
      service.shuffle([1, 2, 3, 4, 5, 6, 7], { bank: 'deck' }),
      service.rollDice(1, 100).total,
    ];
    const a = draw(createRandomness({ seed: 'session-alpha', journal: createJournal() }));
    const b = draw(createRandomness({ seed: 'session-alpha', journal: createJournal() }));
    expect(a).toEqual(b);
  });

  it('different seeds diverge', () => {
    const a = createRandomness({ seed: 'session-alpha', journal: createJournal() });
    const b = createRandomness({ seed: 'session-beta', journal: createJournal() });
    const rollsA = Array.from({ length: 20 }, () => a.intInclusive(1, 6));
    const rollsB = Array.from({ length: 20 }, () => b.intInclusive(1, 6));
    expect(rollsA).not.toEqual(rollsB);
  });
});

describe('seed banks', () => {
  it('draws on one bank do not shift the outcomes of another bank', () => {
    const withBoth = createRandomness({ seed: 99, journal: createJournal() });
    const a1 = withBoth.intInclusive(1, 1000, { bank: 'a' });
    withBoth.intInclusive(1, 1000, { bank: 'b' });
    const a2 = withBoth.intInclusive(1, 1000, { bank: 'a' });

    const onlyA = createRandomness({ seed: 99, journal: createJournal() });
    const a1Alone = onlyA.intInclusive(1, 1000, { bank: 'a' });
    const a2Alone = onlyA.intInclusive(1, 1000, { bank: 'a' });

    expect([a1, a2]).toEqual([a1Alone, a2Alone]);
  });

  it('uses the default bank when a draw names none', () => {
    const journal = createJournal();
    const service = createRandomness({ seed: 7, journal });
    service.rollDice(1, 6);
    expect(drawRecords(journal)[0]!.bank).toBe(DEFAULT_BANK);
  });

  it('honors a configured default bank name', () => {
    const journal = createJournal();
    const service = createRandomness({ seed: 7, journal, defaultBank: 'weather' });
    service.rollDice(1, 6);
    expect(drawRecords(journal)[0]!.bank).toBe('weather');
  });

  it('rejects invalid bank names with INVALID_BANK', () => {
    const service = createRandomness({ seed: 7, journal: createJournal() });
    for (const bank of ['', 42, null]) {
      const error = captureRandomnessError(() =>
        service.rollDice(1, 6, { bank: bank as string }),
      );
      expect(error.code).toBe('INVALID_BANK');
    }
  });
});

describe('dice rolls', () => {
  it('returns the right number of in-range rolls and their total', () => {
    const service = createRandomness({ seed: 'dice-test', journal: createJournal() });
    for (let i = 0; i < 200; i++) {
      const { rolls, total } = service.rollDice(3, 6);
      expect(rolls).toHaveLength(3);
      for (const roll of rolls) {
        expect(roll).toBeGreaterThanOrEqual(1);
        expect(roll).toBeLessThanOrEqual(6);
        expect(Number.isInteger(roll)).toBe(true);
      }
      expect(total).toBe(rolls.reduce((sum, roll) => sum + roll, 0));
    }
  });

  it('rejects invalid dice arguments with typed codes and journals nothing', () => {
    const journal = createJournal();
    const service = createRandomness({ seed: 'dice-test', journal });
    const cases: [() => unknown, RandomnessErrorCode][] = [
      [() => service.rollDice(0, 6), 'INVALID_COUNT'],
      [() => service.rollDice(-2, 6), 'INVALID_COUNT'],
      [() => service.rollDice(1.5, 6), 'INVALID_COUNT'],
      [() => service.rollDice(2, 1), 'INVALID_SIDES'],
      [() => service.rollDice(2, 0), 'INVALID_SIDES'],
      [() => service.rollDice(2, 6.5), 'INVALID_SIDES'],
    ];
    for (const [call, code] of cases) {
      expect(captureRandomnessError(call).code).toBe(code);
    }
    expect(journal.events).toHaveLength(0);
  });
});

describe('range integers, picks, and shuffles', () => {
  it('draws integers within the closed range', () => {
    const service = createRandomness({ seed: 'int-test', journal: createJournal() });
    for (let i = 0; i < 200; i++) {
      const value = service.intInclusive(1, 10);
      expect(value).toBeGreaterThanOrEqual(1);
      expect(value).toBeLessThanOrEqual(10);
      expect(Number.isInteger(value)).toBe(true);
    }
    expect(service.intInclusive(5, 5)).toBe(5);
  });

  it('rejects invalid ranges with INVALID_RANGE', () => {
    const journal = createJournal();
    const service = createRandomness({ seed: 'int-test', journal });
    const cases: [() => unknown][] = [
      [() => service.intInclusive(10, 1)],
      [() => service.intInclusive(1.5, 10)],
      [() => service.intInclusive(1, 10.5)],
      [() => service.intInclusive(0, 0x100000000)],
    ];
    for (const [call] of cases) {
      expect(captureRandomnessError(call).code).toBe('INVALID_RANGE');
    }
    expect(journal.events).toHaveLength(0);
  });

  it('pick returns the item at the recorded index', () => {
    const journal = createJournal();
    const service = createRandomness({ seed: 'pick-test', journal });
    const items = ['sword', 'shield', 'potion', 'scroll', 'gem'];
    for (let i = 0; i < 50; i++) {
      const item = service.pick(items);
      const record = drawRecords(journal).at(-1)!;
      expect(record.kind).toBe('pick');
      expect(record.rolls).toEqual([items.indexOf(item)]);
    }
  });

  it('shuffle preserves elements and records the exact permutation', () => {
    const journal = createJournal();
    const service = createRandomness({ seed: 'shuffle-test', journal });
    const items = ['a', 'b', 'c', 'd', 'e', 'f', 'g'];
    const shuffled = service.shuffle(items);
    const record = drawRecords(journal).at(-1)!;
    expect(record.kind).toBe('shuffle');
    if (record.kind !== 'shuffle') {
      throw new Error('expected a shuffle record');
    }
    expect(record.itemCount).toBe(items.length);
    // The permutation maps result positions to original indices.
    expect([...shuffled]).toEqual(record.rolls.map((index) => items[index]));
    // Elements are preserved exactly.
    expect([...shuffled].sort()).toEqual([...items].sort());
    // The input is not modified.
    expect(items).toEqual(['a', 'b', 'c', 'd', 'e', 'f', 'g']);
  });

  it('rejects empty items with EMPTY_ITEMS and journals nothing', () => {
    const journal = createJournal();
    const service = createRandomness({ seed: 'pick-test', journal });
    expect(captureRandomnessError(() => service.pick([])).code).toBe('EMPTY_ITEMS');
    expect(captureRandomnessError(() => service.shuffle([])).code).toBe('EMPTY_ITEMS');
    expect(journal.events).toHaveLength(0);
  });

  it('single-item draws consume no randomness but still record their fact', () => {
    const journal = createJournal();
    const service = createRandomness({ seed: 'single-test', journal });
    expect(service.pick(['only'])).toBe('only');
    expect([...service.shuffle(['only'])]).toEqual(['only']);
    const records = drawRecords(journal);
    expect(records).toHaveLength(2);
    expect(records[0]).toMatchObject({ kind: 'pick', rolls: [0], itemCount: 1 });
    expect(records[1]).toMatchObject({ kind: 'shuffle', rolls: [0], itemCount: 1 });
  });
});

describe('unbiasedness', () => {
  it('fixed-seed d6 rolls are balanced across faces', () => {
    const service = createRandomness({ seed: 'balance', journal: createJournal() });
    const rolls = 12_000;
    const counts = new Map<number, number>();
    for (let i = 0; i < rolls; i++) {
      const { rolls: faces } = service.rollDice(1, 6);
      counts.set(faces[0]!, (counts.get(faces[0]!) ?? 0) + 1);
    }
    expect([...counts.keys()].sort()).toEqual([1, 2, 3, 4, 5, 6]);
    for (const count of counts.values()) {
      // Expected 2000 per face; loose bounds catch gross structural bias
      // (impossible or duplicated faces) while staying deterministic — the
      // seed is fixed, so this sample never varies.
      expect(count).toBeGreaterThan(1700);
      expect(count).toBeLessThan(2300);
    }
  });

  it('fixed-seed d100 draws cover the whole range', () => {
    const service = createRandomness({ seed: 'coverage', journal: createJournal() });
    const seen = new Set<number>();
    for (let i = 0; i < 50_000; i++) {
      seen.add(service.intInclusive(1, 100));
    }
    expect(seen.size).toBe(100);
  });
});

describe('journaling contract', () => {
  it('every successful draw appends exactly one dice.rolled fact with the full shape', () => {
    const journal = createJournal();
    const service = createRandomness({ seed: 'journal-test', journal });
    service.rollDice(2, 6, { bank: 'combat', request: 'goblin attack' });
    service.intInclusive(1, 20, { bank: 'combat' });
    service.pick(['a', 'b', 'c'], { bank: 'encounters' });
    service.shuffle([1, 2, 3], { bank: 'deck' });

    expect(journal.events).toHaveLength(4);
    expect(journal.events.every((event) => event.type === 'dice.rolled')).toBe(true);

    const [dice, int, pick, shuffle] = drawRecords(journal);
    expect(dice).toEqual({
      kind: 'dice',
      bank: 'combat',
      count: 2,
      sides: 6,
      rolls: dice!.rolls,
      request: 'goblin attack',
    });
    expect(dice!.rolls).toHaveLength(2);
    expect(int).toMatchObject({ kind: 'int', bank: 'combat', min: 1, max: 20 });
    expect(int!.rolls).toHaveLength(1);
    expect(pick).toMatchObject({ kind: 'pick', bank: 'encounters', itemCount: 3 });
    expect(shuffle).toMatchObject({ kind: 'shuffle', bank: 'deck', itemCount: 3 });
    expect(shuffle!.rolls).toHaveLength(3);
  });

  it('records the outcome values as the rolls', () => {
    const journal = createJournal();
    const service = createRandomness({ seed: 'journal-test', journal });
    const { rolls } = service.rollDice(2, 6);
    expect(drawRecords(journal)[0]!.rolls).toEqual([...rolls]);
    const value = service.intInclusive(3, 7);
    expect(drawRecords(journal)[1]!.rolls).toEqual([value]);
  });

  it('failed calls leave the journal unchanged', () => {
    const journal = createJournal();
    const service = createRandomness({ seed: 'journal-test', journal });
    service.rollDice(1, 6);
    const before = journal.events.length;
    captureRandomnessError(() => service.rollDice(0, 6));
    captureRandomnessError(() => service.pick([]));
    captureRandomnessError(() => service.intInclusive(5, 1));
    expect(journal.events).toHaveLength(before);
  });

  it('rejects a non-journal config with INVALID_CONFIG', () => {
    const error = captureRandomnessError(() =>
      createRandomness({ seed: 1, journal: {} as Journal }),
    );
    expect(error.code).toBe('INVALID_CONFIG');
  });
});
