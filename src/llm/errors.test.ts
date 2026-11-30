/**
 * Tests for the LLM seam's error model and result shapes: stable codes at
 * construction, and the completion result union — text or a structured
 * transport failure — as the contract every fake client and adapter
 * implements.
 */
import { describe, expect, it } from 'vitest';
import { LlmError } from './errors.js';
import type { LlmClient, LlmCompletionResult } from './types.js';

describe('LlmError', () => {
  it('carries stable codes and a distinct name', () => {
    const missing = new LlmError('MISSING_CONFIG', 'missing LLM_BASE_URL');
    const invalid = new LlmError('INVALID_CONFIG', 'model must be a string');
    expect(missing.code).toBe('MISSING_CONFIG');
    expect(invalid.code).toBe('INVALID_CONFIG');
    expect(missing.name).toBe('LlmError');
    expect(missing).toBeInstanceOf(Error);
    expect(missing.message).toBe('missing LLM_BASE_URL');
  });
});

describe('LlmCompletionResult union', () => {
  /** A fake client returning a canned result — the seam every test uses. */
  function fakeClient(result: LlmCompletionResult): LlmClient {
    return {
      complete: () => Promise.resolve(result),
    };
  }

  it('success carries the completion text', async () => {
    const client = fakeClient({ ok: true, text: '{"narration":"The goblin lunges."}' });
    const result = await client.complete({ messages: [{ role: 'user', content: 'hi' }] });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.text).toBe('{"narration":"The goblin lunges."}');
    }
  });

  it('each transport failure kind carries its kind and a detail', async () => {
    type LlmFailure = Extract<LlmCompletionResult, { ok: false }>;
    const failures: readonly LlmFailure[] = [
      { ok: false, kind: 'http', detail: 'LLM HTTP 502: bad gateway' },
      { ok: false, kind: 'network', detail: 'connection refused' },
      { ok: false, kind: 'empty', detail: 'LLM returned empty content' },
    ];
    for (const failure of failures) {
      const client = fakeClient(failure);
      const result = await client.complete({ messages: [{ role: 'user', content: 'hi' }] });
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.kind).toBe(failure.kind);
        expect(result.detail).toBe(failure.detail);
      }
    }
  });
});
