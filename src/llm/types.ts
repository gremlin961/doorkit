/**
 * LLM seam types — the transport-only boundary to any OpenAI-compatible
 * endpoint.
 *
 * The client is injectable so every Layer 1 content service (Narrator,
 * NPC Actor, Scribe) and every test can swap the transport: production
 * uses the HTTP adapter; tests use in-memory fakes with zero network.
 * The client is transport ONLY — it never parses JSON, never judges
 * refusals, never retries, and never throws on transport failures.
 * Interpretation of the text (extraction, refusal detection) belongs to
 * the pure utilities; retries and declines belong to the services and
 * the turn loop. The engine keeps its authority: the LLM proposes.
 */

/** A chat message role, as spoken by OpenAI-compatible endpoints. */
export type LlmMessageRole = 'system' | 'user' | 'assistant';

/** One message in a completion request. */
export interface LlmMessage {
  readonly role: LlmMessageRole;
  readonly content: string;
}

/** What a Layer 1 service asks the LLM for: one completion. */
export interface LlmCompletionRequest {
  /** The messages, in order — typically one system prompt and one user prompt. */
  readonly messages: readonly LlmMessage[];
  /** Maximum tokens to generate; the adapter's default applies when absent. */
  readonly maxTokens?: number;
  /** Sampling temperature; the adapter's default applies when absent. */
  readonly temperature?: number;
}

/** Why a completion produced no text. */
export type LlmFailureKind =
  /** The endpoint answered with a non-2xx status. */
  | 'http'
  /** The request could not be sent or completed (connection, timeout). */
  | 'network'
  /** The endpoint answered 2xx but carried no content. */
  | 'empty';

/** The outcome of one completion: text, or a structured transport failure. */
export type LlmCompletionResult =
  | { readonly ok: true; readonly text: string }
  | { readonly ok: false; readonly kind: LlmFailureKind; readonly detail: string };

/** The transport-only seam to an OpenAI-compatible endpoint. */
export interface LlmClient {
  /**
   * Request one completion. Resolves to the completion text or a
   * structured failure — never throws, never parses, never retries.
   */
  complete(request: LlmCompletionRequest): Promise<LlmCompletionResult>;
}
