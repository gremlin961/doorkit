/**
 * The OpenAI-compatible HTTP adapter and its env-driven factory.
 *
 * `createEnvLlmClient` reads `LLM_BASE_URL`, `LLM_API_KEY`, and
 * `LLM_MODEL` from the environment (trailing slashes trimmed, the
 * BarneySplat v1 pattern) and fails construction with `MISSING_CONFIG`
 * naming every missing variable — fail-fast at startup, never
 * mid-session. `createHttpLlmClient` validates its config
 * (`INVALID_CONFIG`) and performs transport only: POST to
 * `<base>/chat/completions` with the model, the messages, a JSON-object
 * response format, and the key solely in the Authorization header. Every
 * transport outcome — text, HTTP error, network failure, empty content —
 * resolves as a structured result; `complete` never throws.
 *
 * The key never enters tracked files, logs, or error details.
 */
import { LlmError } from './errors.js';
import type {
  LlmClient,
  LlmCompletionRequest,
  LlmCompletionResult,
} from './types.js';

/** The environment shape the factory reads (a subset of Node's ProcessEnv). */
export type LlmEnv = Readonly<Record<string, string | undefined>>;

/** Configuration for the HTTP adapter. */
export interface LlmClientConfig {
  /** Base URL of the OpenAI-compatible endpoint, without a trailing slash. */
  readonly baseUrl: string;
  /** Bearer key; sent only in the Authorization header. */
  readonly apiKey: string;
  /** The model name the endpoint expects. */
  readonly model: string;
  /** Request timeout in milliseconds. Defaults to {@link DEFAULT_TIMEOUT_MS}. */
  readonly timeoutMs?: number;
}

/** Default request timeout. */
export const DEFAULT_TIMEOUT_MS = 120_000;

/** Default maximum tokens per completion. */
export const DEFAULT_MAX_TOKENS = 1500;

/** Default sampling temperature. */
export const DEFAULT_TEMPERATURE = 0.85;

/** The environment variables the factory requires. */
const REQUIRED_ENV_VARS = ['LLM_BASE_URL', 'LLM_API_KEY', 'LLM_MODEL'] as const;

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0;
}

/**
 * Builds a client from environment variables. Missing or empty variables
 * fail construction with `MISSING_CONFIG`, naming every one of them.
 */
export function createEnvLlmClient(env: LlmEnv = process.env): LlmClient {
  const missing = REQUIRED_ENV_VARS.filter((name) => !isNonEmptyString(env[name]));
  if (missing.length > 0) {
    throw new LlmError('MISSING_CONFIG', `missing environment variables: ${missing.join(', ')}`);
  }
  return createHttpLlmClient({
    baseUrl: (env.LLM_BASE_URL as string).replace(/\/+$/, ''),
    apiKey: env.LLM_API_KEY as string,
    model: env.LLM_MODEL as string,
  });
}

/**
 * Builds the HTTP adapter. Configuration is validated at construction;
 * transport failures during `complete` are structured results, never
 * errors.
 */
export function createHttpLlmClient(config: LlmClientConfig): LlmClient {
  if (typeof config !== 'object' || config === null) {
    throw new LlmError('INVALID_CONFIG', 'config must be an object');
  }
  if (!isNonEmptyString(config.baseUrl)) {
    throw new LlmError('INVALID_CONFIG', 'baseUrl must be a non-empty string');
  }
  if (!isNonEmptyString(config.apiKey)) {
    throw new LlmError('INVALID_CONFIG', 'apiKey must be a non-empty string');
  }
  if (!isNonEmptyString(config.model)) {
    throw new LlmError('INVALID_CONFIG', 'model must be a non-empty string');
  }
  if (config.timeoutMs !== undefined && (!Number.isFinite(config.timeoutMs) || config.timeoutMs <= 0)) {
    throw new LlmError('INVALID_CONFIG', `timeoutMs must be a positive number, got ${String(config.timeoutMs)}`);
  }
  const timeoutMs = config.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const url = `${config.baseUrl}/chat/completions`;

  return {
    async complete(request: LlmCompletionRequest): Promise<LlmCompletionResult> {
      try {
        const response = await fetch(url, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${config.apiKey}`,
          },
          body: JSON.stringify({
            model: config.model,
            messages: request.messages,
            max_tokens: request.maxTokens ?? DEFAULT_MAX_TOKENS,
            temperature: request.temperature ?? DEFAULT_TEMPERATURE,
            response_format: { type: 'json_object' },
          }),
          signal: AbortSignal.timeout(timeoutMs),
        });
        if (!response.ok) {
          const body = await response.text().catch(() => '');
          return {
            ok: false,
            kind: 'http',
            detail: `LLM HTTP ${response.status}: ${body.slice(0, 300)}`,
          };
        }
        const payload = (await response.json().catch(() => undefined)) as
          | { choices?: Array<{ message?: { content?: string } }> }
          | undefined;
        const content = payload?.choices?.[0]?.message?.content;
        if (typeof content !== 'string' || !content.trim()) {
          return { ok: false, kind: 'empty', detail: 'LLM returned empty content' };
        }
        return { ok: true, text: content };
      } catch (error) {
        const detail = error instanceof Error ? error.message : String(error);
        return { ok: false, kind: 'network', detail: `LLM request failed: ${detail}` };
      }
    },
  };
}
