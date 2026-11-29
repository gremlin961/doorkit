/**
 * The Randomness Service: the engine's only source of randomness and
 * outcomes.
 *
 * Constructed with an explicit session seed and the session journal, it
 * organizes randomness into named seed banks — independent streams derived
 * from the seed and bank name — so one subsystem's consumption order never
 * shifts another's outcomes. Every successful draw appends exactly one
 * `dice.rolled` fact to the journal before the result is returned: a draw
 * cannot happen without its fact being recorded. Argument validation runs
 * first, so rejected calls consume no randomness and journal nothing.
 *
 * Engine authority: outcomes come from here, never from the LLM. Where a
 * game's rules module delegates adjudication to engine-owned dice, the LLM
 * only narrates the recorded result.
 */
import { DICE_ROLLED } from '../journal/index.js';
import { RandomnessError } from './errors.js';
import { restoreBanks } from './restore.js';
import {
  createPrng,
  deriveBankSeed,
  drawDiceRolls,
  drawInt,
  drawPermutation,
  drawPickIndex,
  normalizeSeed,
} from './prng.js';
import type { Prng } from './prng.js';
import type {
  DiceRoll,
  DrawOptions,
  DrawRecord,
  RandomnessConfig,
  RandomnessService,
} from './types.js';

/** The bank used when a draw names no bank. */
export const DEFAULT_BANK = 'default';

function validateBankName(name: string): string {
  if (typeof name !== 'string' || name.length === 0) {
    throw new RandomnessError('INVALID_BANK', 'bank name must be a non-empty string');
  }
  return name;
}

function validateCount(count: number): void {
  if (!Number.isInteger(count) || count < 1) {
    throw new RandomnessError('INVALID_COUNT', `count must be an integer >= 1, got ${count}`);
  }
}

function validateSides(sides: number): void {
  if (!Number.isInteger(sides) || sides < 2) {
    throw new RandomnessError('INVALID_SIDES', `sides must be an integer >= 2, got ${sides}`);
  }
}

function validateRange(min: number, max: number): void {
  if (!Number.isInteger(min) || !Number.isInteger(max) || min > max) {
    throw new RandomnessError(
      'INVALID_RANGE',
      `range must be two integers with min <= max, got [${min}, ${max}]`,
    );
  }
  // A span above 2^32 - 1 cannot be sampled from 32-bit output without an
  // endless rejection loop, so it is rejected outright.
  if (max - min > 0xffffffff) {
    throw new RandomnessError(
      'INVALID_RANGE',
      `range span must be at most 2^32 - 1, got ${max - min}`,
    );
  }
}

function validateItems(items: readonly unknown[]): void {
  if (!Array.isArray(items) || items.length === 0) {
    throw new RandomnessError('EMPTY_ITEMS', 'items must be a non-empty array');
  }
}

/**
 * Creates a randomness service. If the journal already holds draws from a
 * previous run of this session, each bank is positioned after its recorded
 * draws — verified against the seed — so play continues exactly where it
 * stopped (see `restore.ts`).
 */
export function createRandomness(config: RandomnessConfig): RandomnessService {
  const sessionSeed = normalizeSeed(config.seed);
  const defaultBank = validateBankName(config.defaultBank ?? DEFAULT_BANK);
  const journal = config.journal;
  if (!journal || typeof journal.append !== 'function' || !Array.isArray(journal.events)) {
    throw new RandomnessError('INVALID_CONFIG', 'journal must be a DoorKit event journal');
  }

  const banks = restoreBanks(sessionSeed, journal);

  function bankFor(name: string): Prng {
    let bank = banks.get(name);
    if (!bank) {
      bank = createPrng(deriveBankSeed(sessionSeed, name));
      banks.set(name, bank);
    }
    return bank;
  }

  function resolveBank(options?: DrawOptions): string {
    // Only a genuinely absent option falls back to the default bank; an
    // explicitly passed null (a caller bug) is rejected like any other
    // invalid name.
    const name = options?.bank === undefined ? defaultBank : options.bank;
    return validateBankName(name);
  }

  function record(record: DrawRecord): void {
    journal.append(DICE_ROLLED, record);
  }

  function requestOf(options?: DrawOptions): { request?: string } | undefined {
    return options?.request === undefined ? undefined : { request: options.request };
  }

  return {
    rollDice(count: number, sides: number, options?: DrawOptions): DiceRoll {
      validateCount(count);
      validateSides(sides);
      const bankName = resolveBank(options);
      const bank = bankFor(bankName);
      const rolls = Object.freeze(drawDiceRolls(bank, count, sides));
      const total = rolls.reduce((sum, roll) => sum + roll, 0);
      record({
        kind: 'dice',
        bank: bankName,
        count,
        sides,
        rolls,
        ...requestOf(options),
      });
      return { rolls, total };
    },

    intInclusive(min: number, max: number, options?: DrawOptions): number {
      validateRange(min, max);
      const bankName = resolveBank(options);
      const bank = bankFor(bankName);
      const value = drawInt(bank, min, max);
      record({
        kind: 'int',
        bank: bankName,
        min,
        max,
        rolls: [value],
        ...requestOf(options),
      });
      return value;
    },

    pick<T>(items: readonly T[], options?: DrawOptions): T {
      validateItems(items);
      const bankName = resolveBank(options);
      const bank = bankFor(bankName);
      const index = drawPickIndex(bank, items.length);
      record({
        kind: 'pick',
        bank: bankName,
        itemCount: items.length,
        rolls: [index],
        ...requestOf(options),
      });
      return items[index]!;
    },

    shuffle<T>(items: readonly T[], options?: DrawOptions): readonly T[] {
      validateItems(items);
      const bankName = resolveBank(options);
      const bank = bankFor(bankName);
      const permutation = Object.freeze(drawPermutation(bank, items.length));
      const result = permutation.map((originalIndex) => items[originalIndex]!);
      record({
        kind: 'shuffle',
        bank: bankName,
        itemCount: items.length,
        rolls: permutation,
        ...requestOf(options),
      });
      return Object.freeze(result);
    },
  };
}
