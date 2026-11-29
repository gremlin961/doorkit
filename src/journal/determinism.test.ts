import { describe, expect, it } from 'vitest';
import { createJournal, fold, reMaterialize } from './journal.js';
import { DICE_ROLLED } from './registry.js';
import { deserialize, serialize } from './serialize.js';
import {
  buildSessionJournal,
  initialSessionState,
  sessionReducer,
} from './test-support.js';

/**
 * The determinism test (design Decision 11): the same journal always folds
 * to the same state. Deterministic fixtures only — no fuzzing.
 */
describe('deterministic fold guarantee', () => {
  it('same journal, same state — incremental, repeated, and from scratch', () => {
    const journal = buildSessionJournal();
    const fromScratch = reMaterialize(journal, sessionReducer, initialSessionState);
    const repeated = reMaterialize(journal, sessionReducer, initialSessionState);
    const incremental = fold(journal.events, sessionReducer, initialSessionState);
    expect(repeated).toStrictEqual(fromScratch);
    expect(incremental).toStrictEqual(fromScratch);
  });

  it('same journal, same state — including the serialized-then-deserialized copy', () => {
    const journal = buildSessionJournal();
    const copy = deserialize(serialize(journal));
    expect(reMaterialize(copy, sessionReducer, initialSessionState)).toStrictEqual(
      reMaterialize(journal, sessionReducer, initialSessionState),
    );
  });

  it('events carry only their sequence number, type, and payload', () => {
    const journal = createJournal();
    const event = journal.append(DICE_ROLLED, { rolls: [4] });
    expect(Object.keys(event).sort()).toEqual(['payload', 'seq', 'type']);
  });
});
