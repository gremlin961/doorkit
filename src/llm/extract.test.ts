/**
 * Tests for the pure completion-text utilities: robust JSON extraction
 * (bare, reasoning-wrapped, fenced, prose-wrapped, brace-in-string) and
 * refusal detection. All fixtures build reasoning-block delimiters from
 * escaped angle brackets so this source never carries the literal tags.
 */
import { describe, expect, it } from 'vitest';
import { REFUSAL_RE, extractJSON, isRefusal } from './extract.js';

const THINK_OPEN = '\x3Cthink\x3E';
const THINK_CLOSE = '\x3C/think\x3E';

describe('extractJSON', () => {
  it('parses a bare JSON object', () => {
    expect(extractJSON('{"narration": "You arrive."}')).toEqual({ narration: 'You arrive.' });
  });

  it('parses JSON wrapped in a reasoning block', () => {
    const text = `${THINK_OPEN}The player has gold, so buying is legal.${THINK_CLOSE}\n{"tags":["tavern"],"narration":"A round for the house."}`;
    expect(extractJSON(text)).toEqual({ tags: ['tavern'], narration: 'A round for the house.' });
  });

  it('ignores braces inside a reasoning block when scanning', () => {
    const text = `${THINK_OPEN}maybe {"tags": ["decoy"]}? no.${THINK_CLOSE} {"tags":["real"],"narration":"The real one."}`;
    expect(extractJSON(text)).toEqual({ tags: ['real'], narration: 'The real one.' });
  });

  it('parses JSON inside a code fence, with or without a language tag', () => {
    const fenced = '```json\n{"narration":"Fenced."}\n```';
    const bareFence = '```\n{"narration":"Bare fence."}\n```';
    expect(extractJSON(fenced)).toEqual({ narration: 'Fenced.' });
    expect(extractJSON(bareFence)).toEqual({ narration: 'Bare fence.' });
  });

  it('scans balanced braces out of surrounding prose', () => {
    const text = 'Sure! Here is the scene: {"tags":["gate"],"narration":"The gate creaks."} — hope it helps.';
    expect(extractJSON(text)).toEqual({ tags: ['gate'], narration: 'The gate creaks.' });
  });

  it('handles braces inside JSON strings while scanning', () => {
    const text = 'Noise before {"narration":"He shouts {loud} and {proud}!","tags":["shout"]} and after.';
    expect(extractJSON(text)).toEqual({
      narration: 'He shouts {loud} and {proud}!',
      tags: ['shout'],
    });
  });

  it('reports absence for prose without any JSON object', () => {
    expect(extractJSON('The goblin lunges across the room.')).toBeUndefined();
    expect(extractJSON('')).toBeUndefined();
    expect(extractJSON('   ')).toBeUndefined();
  });

  it('reports absence for a malformed object instead of throwing', () => {
    expect(extractJSON('{narration: broken')).toBeUndefined();
    expect(extractJSON('{"unclosed": "string')).toBeUndefined();
  });

  it('never throws on adversarial input', () => {
    for (const text of ['{', '}}', '{"a":}', '\\', '"quoted"']) {
      expect(() => extractJSON(text)).not.toThrow();
    }
  });
});

describe('isRefusal', () => {
  it('detects first-person refusals', () => {
    for (const text of [
      "I can't help with that.",
      'I cannot assist with this request.',
      "I'm unable to comply.",
      'I will not generate that content.',
      'That is against my guidelines.',
      'Unable to fulfill this request.',
    ]) {
      expect(isRefusal(text)).toBe(true);
    }
  });

  it('is case-insensitive', () => {
    expect(isRefusal('I CANNOT ASSIST')).toBe(true);
  });

  it('does not flag ordinary prose', () => {
    for (const text of [
      'The goblin lunges; you cannot dodge in time.',
      'You can take the stairs or the chute.',
      'The wizard refuses your coin with a smile.',
      'I can take you to the tavern, if you like.',
    ]) {
      expect(isRefusal(text)).toBe(false);
    }
  });

  it('exports the regex for callers that stream text', () => {
    expect(REFUSAL_RE.test("I won't do that.")).toBe(true);
  });
});
