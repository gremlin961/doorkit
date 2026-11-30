/**
 * Tests for the env factory and the HTTP adapter — fully offline: the
 * factory reads a fake env object, and the adapter runs against a stubbed
 * global `fetch`, asserting the request shape (path, headers, body,
 * response format) and the failure mapping (http / network / empty)
 * without touching the network or the real environment.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_MAX_TOKENS, DEFAULT_TEMPERATURE, createEnvLlmClient, createHttpLlmClient } from './client.js';
import { LlmError } from './errors.js';
import type { LlmClient } from './types.js';

afterEach(() => {
  vi.unstubAllGlobals();
});

/** Stubs global fetch and returns the mock for inspection. */
function stubFetch(implementation: () => Promise<unknown>): ReturnType<typeof vi.fn> {
  const fetchMock = vi.fn(implementation);
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

/** A 2xx response carrying one completion. */
function okResponse(content: string) {
  return {
    ok: true,
    status: 200,
    json: () => Promise.resolve({ choices: [{ message: { content } }] }),
  };
}

const config = {
  baseUrl: 'http://localhost:8080/api',
  apiKey: 'sk-test',
  model: 'test-model',
};

describe('createEnvLlmClient', () => {
  it('builds a client from the three variables, trimming trailing slashes', async () => {
    const fetchMock = stubFetch(() => Promise.resolve(okResponse('{"narration":"hi"}')));
    const client = createEnvLlmClient({
      LLM_BASE_URL: 'http://localhost:8080/api/',
      LLM_API_KEY: 'sk-env',
      LLM_MODEL: 'env-model',
    });
    const result = await client.complete({ messages: [{ role: 'user', content: 'narrate' }] });
    expect(result).toEqual({ ok: true, text: '{"narration":"hi"}' });
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('http://localhost:8080/api/chat/completions');
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer sk-env');
  });

  it('fails construction naming every missing variable', () => {
    try {
      createEnvLlmClient({ LLM_MODEL: 'env-model' });
      expect.unreachable('expected construction to throw');
    } catch (error) {
      expect(error).toBeInstanceOf(LlmError);
      const llmError = error as LlmError;
      expect(llmError.code).toBe('MISSING_CONFIG');
      expect(llmError.message).toContain('LLM_BASE_URL');
      expect(llmError.message).toContain('LLM_API_KEY');
      expect(llmError.message).not.toContain('LLM_MODEL');
    }
  });

  it('treats empty variables as missing', () => {
    expect(() =>
      createEnvLlmClient({ LLM_BASE_URL: 'http://x', LLM_API_KEY: '', LLM_MODEL: 'm' }),
    ).toThrowError(LlmError);
  });
});

describe('createHttpLlmClient', () => {
  it('rejects invalid configuration at construction', () => {
    for (const bad of [
      { ...config, baseUrl: '' },
      { ...config, apiKey: '' },
      { ...config, model: 42 as unknown as string },
      { ...config, timeoutMs: 0 },
      { ...config, timeoutMs: -5 },
    ]) {
      expect(() => createHttpLlmClient(bad)).toThrowError(LlmError);
      expect(() => createHttpLlmClient(bad)).toThrowError(/INVALID_CONFIG|must be/);
    }
    try {
      createHttpLlmClient({ ...config, timeoutMs: 0 });
    } catch (error) {
      expect((error as LlmError).code).toBe('INVALID_CONFIG');
    }
  });

  it('posts the OpenAI-compatible request shape with the key only in the header', async () => {
    const fetchMock = stubFetch(() => Promise.resolve(okResponse('{"narration":"You arrive."}')));
    const client = createHttpLlmClient(config);
    const result = await client.complete({
      messages: [
        { role: 'system', content: 'You are the narrator.' },
        { role: 'user', content: 'Narrate the arrival.' },
      ],
    });
    expect(result).toEqual({ ok: true, text: '{"narration":"You arrive."}' });

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('http://localhost:8080/api/chat/completions');
    expect(init.method).toBe('POST');
    const headers = init.headers as Record<string, string>;
    expect(headers['Content-Type']).toBe('application/json');
    expect(headers.Authorization).toBe('Bearer sk-test');
    const body = JSON.parse(init.body as string) as Record<string, unknown>;
    expect(body.model).toBe('test-model');
    expect(body.messages).toEqual([
      { role: 'system', content: 'You are the narrator.' },
      { role: 'user', content: 'Narrate the arrival.' },
    ]);
    expect(body.response_format).toEqual({ type: 'json_object' });
    expect(body.max_tokens).toBe(DEFAULT_MAX_TOKENS);
    expect(body.temperature).toBe(DEFAULT_TEMPERATURE);
    expect(JSON.stringify(body)).not.toContain('sk-test');
  });

  it('forwards configured maxTokens and temperature', async () => {
    const fetchMock = stubFetch(() => Promise.resolve(okResponse('{}')));
    const client = createHttpLlmClient(config);
    await client.complete({
      messages: [{ role: 'user', content: 'go' }],
      maxTokens: 300,
      temperature: 0.4,
    });
    const body = JSON.parse((fetchMock.mock.calls[0] as [string, RequestInit])[1].body as string) as Record<string, unknown>;
    expect(body.max_tokens).toBe(300);
    expect(body.temperature).toBe(0.4);
  });

  it('returns prose, garbage, and refusals verbatim — it does not parse or judge', async () => {
    for (const text of ["I can't help with that.", 'garbage { not json', 'Plain narrative prose.']) {
      stubFetch(() => Promise.resolve(okResponse(text)));
      const client = createHttpLlmClient(config);
      const result = await client.complete({ messages: [{ role: 'user', content: 'go' }] });
      expect(result).toEqual({ ok: true, text });
    }
  });

  it('maps a non-2xx response to an http failure carrying the status', async () => {
    stubFetch(() =>
      Promise.resolve({ ok: false, status: 502, text: () => Promise.resolve('bad gateway') }),
    );
    const client = createHttpLlmClient(config);
    const result = await client.complete({ messages: [{ role: 'user', content: 'go' }] });
    expect(result).toMatchObject({ ok: false, kind: 'http' });
    if (!result.ok) expect(result.detail).toContain('502');
  });

  it('maps a connection failure to a network failure', async () => {
    stubFetch(() => Promise.reject(new Error('connection refused')));
    const client = createHttpLlmClient(config);
    const result = await client.complete({ messages: [{ role: 'user', content: 'go' }] });
    expect(result).toMatchObject({ ok: false, kind: 'network' });
    if (!result.ok) expect(result.detail).toContain('connection refused');
  });

  it('maps absent or blank content to an empty failure', async () => {
    stubFetch(() => Promise.resolve(okResponse('   ')));
    const client = createHttpLlmClient(config);
    const blank = await client.complete({ messages: [{ role: 'user', content: 'go' }] });
    expect(blank).toMatchObject({ ok: false, kind: 'empty' });

    stubFetch(() => Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({}) }));
    const noChoices = await client.complete({ messages: [{ role: 'user', content: 'go' }] });
    expect(noChoices).toMatchObject({ ok: false, kind: 'empty' });

    stubFetch(() =>
      Promise.resolve({ ok: true, status: 200, json: () => Promise.reject(new Error('not json')) }),
    );
    const unparseable = await client.complete({ messages: [{ role: 'user', content: 'go' }] });
    expect(unparseable).toMatchObject({ ok: false, kind: 'empty' });
  });

  it('never throws, whatever the network does', async () => {
    const client: LlmClient = createHttpLlmClient(config);
    stubFetch(() => Promise.reject(new Error('boom')));
    await expect(client.complete({ messages: [] })).resolves.toMatchObject({ ok: false });
    stubFetch(() => {
      throw new Error('sync boom');
    });
    await expect(client.complete({ messages: [] })).resolves.toMatchObject({ ok: false, kind: 'network' });
  });
});
