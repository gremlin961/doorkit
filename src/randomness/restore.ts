/**
 * Deterministic resume: positioning the service's banks from the journal.
 *
 * On creation the service scans the journal, in sequence order, for its own
 * draw records — `dice.rolled` events carrying the draw-record shape — and
 * re-executes each recorded draw shape against a fresh bank stream. This
 * advances the generator deterministically to the position it had when the
 * session stopped; it is reconstruction, not re-simulation: the outcomes
 * are read from the journal, and re-execution exists to (a) advance the
 * stream and (b) verify the recorded outcomes reproduce under the seed. A
 * mismatch means the seed is wrong or the journal was altered, and fails
 * creation with a precise error.
 *
 * `dice.rolled` events that do not claim to be service draw records (no
 * known draw kind) are foreign facts — a game may append its own — and are
 * ignored. An event claiming a known kind with a malformed shape is
 * corruption and fails with `BAD_DRAW_RECORD`.
 */
import { DICE_ROLLED, isPlainObject } from '../journal/index.js';
import type { Journal, JournalEvent, JsonObject } from '../journal/index.js';
import { RandomnessError } from './errors.js';
import {
  createPrng,
  deriveBankSeed,
  drawDiceRolls,
  drawInt,
  drawPermutation,
  drawPickIndex,
} from './prng.js';
import type { Prng } from './prng.js';
import type { DrawKind, DrawRecord } from './types.js';

const DRAW_KINDS: readonly DrawKind[] = ['dice', 'int', 'pick', 'shuffle'];

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function isNumberArray(value: unknown): value is number[] {
  return Array.isArray(value) && value.length > 0 && value.every(isFiniteNumber);
}

/**
 * Parses a journal event into a draw record. Returns `null` for foreign
 * events (not `dice.rolled`, or no known draw kind); throws
 * `BAD_DRAW_RECORD` for events claiming a known kind with a malformed
 * shape.
 */
function parseDrawRecord(event: JournalEvent): DrawRecord | null {
  if (event.type !== DICE_ROLLED || !isPlainObject(event.payload)) {
    return null;
  }
  const payload = event.payload as JsonObject;
  const kind = payload.kind;
  if (typeof kind !== 'string' || !DRAW_KINDS.includes(kind as DrawKind)) {
    return null;
  }
  const where = `journal event #${event.seq} (kind "${kind}")`;
  const bank = payload.bank;
  if (typeof bank !== 'string' || bank.length === 0) {
    throw new RandomnessError('BAD_DRAW_RECORD', `${where}: "bank" must be a non-empty string`);
  }
  const rolls = payload.rolls;
  if (!isNumberArray(rolls)) {
    throw new RandomnessError(
      'BAD_DRAW_RECORD',
      `${where}: "rolls" must be a non-empty array of finite numbers`,
    );
  }
  switch (kind as DrawKind) {
    case 'dice': {
      const { count, sides } = payload;
      if (!isFiniteNumber(count) || !Number.isInteger(count) || count < 1) {
        throw new RandomnessError('BAD_DRAW_RECORD', `${where}: "count" must be an integer >= 1`);
      }
      if (!isFiniteNumber(sides) || !Number.isInteger(sides) || sides < 2) {
        throw new RandomnessError('BAD_DRAW_RECORD', `${where}: "sides" must be an integer >= 2`);
      }
      if (rolls.length !== count) {
        throw new RandomnessError(
          'BAD_DRAW_RECORD',
          `${where}: "rolls" must hold exactly "count" values (${count})`,
        );
      }
      return { kind: 'dice', bank, count, sides, rolls };
    }
    case 'int': {
      const { min, max } = payload;
      if (!isFiniteNumber(min) || !isFiniteNumber(max) || !Number.isInteger(min) || !Number.isInteger(max) || min > max) {
        throw new RandomnessError(
          'BAD_DRAW_RECORD',
          `${where}: "min" and "max" must be integers with min <= max`,
        );
      }
      if (max - min > 0xffffffff) {
        throw new RandomnessError(
          'BAD_DRAW_RECORD',
          `${where}: range span must be at most 2^32 - 1`,
        );
      }
      if (rolls.length !== 1) {
        throw new RandomnessError('BAD_DRAW_RECORD', `${where}: "rolls" must hold exactly one value`);
      }
      return { kind: 'int', bank, min, max, rolls };
    }
    case 'pick': {
      const { itemCount } = payload;
      if (!isFiniteNumber(itemCount) || !Number.isInteger(itemCount) || itemCount < 1) {
        throw new RandomnessError(
          'BAD_DRAW_RECORD',
          `${where}: "itemCount" must be an integer >= 1`,
        );
      }
      if (rolls.length !== 1) {
        throw new RandomnessError('BAD_DRAW_RECORD', `${where}: "rolls" must hold exactly one value`);
      }
      return { kind: 'pick', bank, itemCount, rolls };
    }
    case 'shuffle': {
      const { itemCount } = payload;
      if (!isFiniteNumber(itemCount) || !Number.isInteger(itemCount) || itemCount < 1) {
        throw new RandomnessError(
          'BAD_DRAW_RECORD',
          `${where}: "itemCount" must be an integer >= 1`,
        );
      }
      if (rolls.length !== itemCount) {
        throw new RandomnessError(
          'BAD_DRAW_RECORD',
          `${where}: "rolls" must be a permutation of ${itemCount} indices`,
        );
      }
      return { kind: 'shuffle', bank, itemCount, rolls };
    }
  }
}

/** Re-executes a draw shape against the bank's stream, returning the outcome values. */
function reexecute(bank: Prng, record: DrawRecord): number[] {
  switch (record.kind) {
    case 'dice':
      return drawDiceRolls(bank, record.count, record.sides);
    case 'int':
      return [drawInt(bank, record.min, record.max)];
    case 'pick':
      return [drawPickIndex(bank, record.itemCount)];
    case 'shuffle':
      return drawPermutation(bank, record.itemCount);
  }
}

function sameNumbers(a: readonly number[], b: readonly number[]): boolean {
  return a.length === b.length && a.every((value, i) => value === b[i]);
}

/**
 * Scans the journal for the service's draw records and returns the banks,
 * each positioned after its recorded draws and verified against the seed.
 */
export function restoreBanks(sessionSeed: number, journal: Journal): Map<string, Prng> {
  const banks = new Map<string, Prng>();
  for (const event of journal.events) {
    const record = parseDrawRecord(event);
    if (!record) {
      continue;
    }
    let bank = banks.get(record.bank);
    if (!bank) {
      bank = createPrng(deriveBankSeed(sessionSeed, record.bank));
      banks.set(record.bank, bank);
    }
    const outcome = reexecute(bank, record);
    if (!sameNumbers(outcome, record.rolls)) {
      throw new RandomnessError(
        'REPLAY_MISMATCH',
        `journal event #${event.seq}: recorded draw on bank "${record.bank}" does not reproduce under this seed`,
      );
    }
  }
  return banks;
}
