/**
 * Tests for the ContentProposal structural validator: field rules, tag
 * format, condition and effect shapes, path grammar, JSON compatibility,
 * and the complete-reasons contract.
 */
import { describe, expect, it } from 'vitest';
import type { ContentProposal } from './types.js';
import { validateContentProposal } from './validate.js';

/** A minimal valid proposal to mutate per test. */
function validProposal(overrides: Partial<ContentProposal> = {}): ContentProposal {
  return {
    tags: ['combat'],
    preconditions: [{ path: 'hp', op: 'gt', value: 0 }],
    narration: 'The goblin lunges.',
    effects: [{ path: 'hp', op: 'add', value: -2 }],
    ...overrides,
  };
}

function reasonsOf(value: unknown): readonly string[] {
  const result = validateContentProposal(value);
  if (result.ok) {
    throw new Error('expected validation to fail');
  }
  return result.reasons;
}

/** A valid proposal with the preconditions replaced by arbitrary (invalid) values. */
function withPreconditions(preconditions: unknown): unknown {
  return { ...validProposal(), preconditions };
}

/** A valid proposal with the effects replaced by arbitrary (invalid) values. */
function withEffects(effects: unknown): unknown {
  return { ...validProposal(), effects };
}

describe('valid proposals', () => {
  it('accepts a minimal valid proposal', () => {
    expect(validateContentProposal(validProposal())).toEqual({ ok: true });
  });

  it('accepts empty preconditions and effects arrays', () => {
    const proposal = validProposal({ preconditions: [], effects: [] });
    expect(validateContentProposal(proposal)).toEqual({ ok: true });
  });

  it('accepts an optional non-empty id', () => {
    expect(validateContentProposal(validProposal({ id: 'seed-goblin-ambush-01' }))).toEqual({
      ok: true,
    });
  });

  it('accepts every precondition op with correct operands', () => {
    const proposal = validProposal({
      preconditions: [
        { path: 'gold', op: 'eq', value: 50 },
        { path: 'gold', op: 'ne', value: 0 },
        { path: 'gold', op: 'lt', value: 100 },
        { path: 'gold', op: 'lte', value: 100 },
        { path: 'gold', op: 'gt', value: 10 },
        { path: 'gold', op: 'gte', value: 10 },
        { path: 'metWizard', op: 'exists' },
        { path: 'metWizard', op: 'missing' },
      ],
    });
    expect(validateContentProposal(proposal)).toEqual({ ok: true });
  });

  it('accepts every effect op with JSON-compatible values', () => {
    const proposal = validProposal({
      effects: [
        { path: 'hp', op: 'add', value: -2 },
        { path: 'location', op: 'set', value: 'tavern' },
        { path: 'flags', op: 'set', value: { metWizard: true, notes: [1, 'two', null] } },
      ],
    });
    expect(validateContentProposal(proposal)).toEqual({ ok: true });
  });

  it('accepts valid paths and tags', () => {
    const proposal = validProposal({
      tags: ['combat', 'tavern', 'goblin-ambush', 'act-2'],
      preconditions: [{ path: 'player.gold', op: 'gte', value: 50 }],
      effects: [{ path: 'quest.stage', op: 'set', value: 2 }],
    });
    expect(validateContentProposal(proposal)).toEqual({ ok: true });
  });
});

describe('required fields and shape', () => {
  it('rejects non-objects', () => {
    for (const value of [null, undefined, 42, 'proposal', [], true]) {
      expect(reasonsOf(value)).toEqual(['proposal must be a JSON object']);
    }
  });

  it('rejects missing required fields, naming each', () => {
    const reasons = reasonsOf({});
    expect(reasons).toContain('missing required field "tags"');
    expect(reasons).toContain('missing required field "preconditions"');
    expect(reasons).toContain('missing required field "narration"');
    expect(reasons).toContain('missing required field "effects"');
  });

  it('rejects mistyped fields, naming the field', () => {
    const reasons = reasonsOf({
      tags: 'combat',
      preconditions: 'none',
      narration: 42,
      effects: null,
    });
    expect(reasons).toContain('"tags" must be a non-empty array of strings');
    expect(reasons).toContain('"preconditions" must be an array of condition objects');
    expect(reasons).toContain('"narration" must be a non-empty string');
    expect(reasons).toContain('"effects" must be an array of effect objects');
  });

  it('rejects an empty tags array and an empty narration', () => {
    const reasons = reasonsOf(validProposal({ tags: [], narration: '' }));
    expect(reasons).toContain('"tags" must be a non-empty array of strings');
    expect(reasons).toContain('"narration" must be a non-empty string');
  });

  it('rejects unknown top-level fields', () => {
    const reasons = reasonsOf({ ...validProposal(), naration: 'typo', extra: 1 });
    expect(reasons).toContain('proposal: unknown field "naration"');
    expect(reasons).toContain('proposal: unknown field "extra"');
  });

  it('rejects a mistyped or empty id', () => {
    expect(reasonsOf(validProposal({ id: '' }))).toContain('"id" must be a non-empty string');
    expect(reasonsOf(validProposal({ id: 7 as unknown as string }))).toContain(
      '"id" must be a non-empty string',
    );
  });
});

describe('tags', () => {
  it('rejects malformed tags, naming the offender', () => {
    const reasons = reasonsOf(validProposal({ tags: ['combat', 'Bad Tag', 'combat_x', '-lead', 'trail-', ''] }));
    expect(reasons).toContain('"tags"[1] must be a kebab-case string (lowercase letters, digits, hyphens), got "Bad Tag"');
    expect(reasons).toContain('"tags"[2] must be a kebab-case string (lowercase letters, digits, hyphens), got "combat_x"');
    expect(reasons).toContain('"tags"[3] must be a kebab-case string (lowercase letters, digits, hyphens), got "-lead"');
    expect(reasons).toContain('"tags"[4] must be a kebab-case string (lowercase letters, digits, hyphens), got "trail-"');
    expect(reasons).toContain('"tags"[5] must be a kebab-case string (lowercase letters, digits, hyphens), got ""');
  });

  it('rejects non-string tag elements without throwing', () => {
    const reasons = reasonsOf(validProposal({ tags: [42] as unknown as string[] }));
    expect(reasons).toContain('"tags"[0] must be a kebab-case string (lowercase letters, digits, hyphens), got number');
  });
});

describe('preconditions', () => {
  it('rejects unknown ops', () => {
    const reasons = reasonsOf(withPreconditions([{ path: 'hp', op: 'between', value: 5 }]));
    expect(reasons).toContain('"preconditions"[0]: "op" must be one of eq, ne, lt, lte, gt, gte, exists, missing');
  });

  it('rejects comparison ops without a value', () => {
    const reasons = reasonsOf(withPreconditions([{ path: 'hp', op: 'gte' }]));
    expect(reasons).toContain('"preconditions"[0]: comparison op "gte" requires a "value"');
  });

  it('rejects existence ops carrying a value', () => {
    const reasons = reasonsOf(
      withPreconditions([{ path: 'metWizard', op: 'exists', value: true }]),
    );
    expect(reasons).toContain('"preconditions"[0]: existence op "exists" must not carry a "value"');
  });

  it('rejects non-object conditions and unknown condition fields', () => {
    const reasons = reasonsOf(withPreconditions(['hp > 0', { path: 'hp', op: 'gt', value: 0, note: 'x' }]));
    expect(reasons).toContain('"preconditions"[0] must be an object');
    expect(reasons).toContain('"preconditions"[1]: unknown field "note"');
  });

  it('rejects non-JSON condition values, naming the field', () => {
    const reasons = reasonsOf(
      withPreconditions([{ path: 'hp', op: 'gte', value: new Date() }]),
    );
    expect(reasons).toContain('"preconditions"[0]: "value" must be a JSON-compatible value');
  });
});

describe('effects', () => {
  it('rejects unknown ops', () => {
    const reasons = reasonsOf(withEffects([{ path: 'hp', op: 'multiply', value: 2 }]));
    expect(reasons).toContain('"effects"[0]: "op" must be one of set, add');
  });

  it('rejects effects without a value', () => {
    const reasons = reasonsOf(withEffects([{ path: 'hp', op: 'add' }]));
    expect(reasons).toContain('"effects"[0]: op "add" requires a "value"');
  });

  it('rejects non-object effects and unknown effect fields', () => {
    const reasons = reasonsOf(withEffects([7, { path: 'hp', op: 'add', value: 1, note: 'x' }]));
    expect(reasons).toContain('"effects"[0] must be an object');
    expect(reasons).toContain('"effects"[1]: unknown field "note"');
  });

  it('rejects non-JSON effect values, naming the field', () => {
    const reasons = reasonsOf(
      withEffects([{ path: 'hp', op: 'add', value: undefined }]),
    );
    expect(reasons).toContain('"effects"[0]: "value" must be a JSON-compatible value');
  });
});

/** Asserts some reason starts with the given prefix (reasons carry detail after it). */
function expectReason(reasons: readonly string[], prefix: string): void {
  expect(reasons.some((reason) => reason.startsWith(prefix))).toBe(true);
}

describe('paths', () => {
  it('rejects empty, empty-segment, and digit-leading paths', () => {
    const reasons = reasonsOf(
      validProposal({
        preconditions: [
          { path: '', op: 'exists' },
          { path: 'a..b', op: 'exists' },
          { path: 'cast.2.status', op: 'exists' },
        ],
        effects: [{ path: '.hp', op: 'set', value: 1 }],
      }),
    );
    expectReason(reasons, '"preconditions"[0]: "path" must be a non-empty string');
    expectReason(reasons, '"preconditions"[1]: "path" must be dot-separated identifier segments');
    expectReason(reasons, '"preconditions"[2]: "path" must be dot-separated identifier segments');
    expectReason(reasons, '"effects"[0]: "path" must be dot-separated identifier segments');
  });
});

describe('complete reasons', () => {
  it('reports one reason per violation, in a fixed order', () => {
    const reasons = reasonsOf({
      tags: ['Bad Tag'],
      preconditions: [{ path: 'hp', op: 'multiply', value: 2 }],
      narration: '',
      effects: [{ path: 'hp', op: 'add' }],
    });
    expect(reasons).toHaveLength(4);
    expect(reasons[0]).toContain('"tags"[0]');
    expect(reasons[1]).toContain('"preconditions"[0]: "op"');
    expect(reasons[2]).toContain('"narration"');
    expect(reasons[3]).toContain('"effects"[0]: op "add" requires a "value"');
  });

  it('is deterministic: repeated validation yields identical reasons', () => {
    const value = { tags: [], narration: 1 };
    expect(reasonsOf(value)).toEqual(reasonsOf(value));
  });

  it('never throws on any input', () => {
    const garbage: unknown[] = [
      null,
      undefined,
      42,
      'string',
      [],
      true,
      new Date(),
      () => 'fn',
      Symbol('sym'),
      { tags: 'nope' },
      { tags: [], preconditions: 'x', narration: 1, effects: null },
      { tags: ['ok'], preconditions: [null], narration: 'x', effects: [undefined] },
      { tags: ['ok'], preconditions: [], narration: 'x', effects: [], id: {} },
      Object.assign(Object.create(null), { tags: ['ok'], narration: 'x' }),
    ];
    for (const value of garbage) {
      expect(() => validateContentProposal(value)).not.toThrow();
      const result = validateContentProposal(value);
      expect(result.ok).toBe(false);
    }
  });

  it('succeeds cleanly with no reasons for a valid proposal', () => {
    const result = validateContentProposal(validProposal());
    expect(result).toEqual({ ok: true });
    if (result.ok) {
      expect('reasons' in result).toBe(false);
    }
  });
});
