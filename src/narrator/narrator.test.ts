/**
 * Tests for the Narrator: one completion per attempt, the candidate
 * passing through unmodified, the failure taxonomy (transport → llm_down
 * report; refusal and unparseable → plain declines), statelessness,
 * options forwarding, and the typed construction boundary. Fully offline:
 * every client is an in-memory fake.
 */
import { describe, expect, it } from 'vitest';
import type { LlmClient, LlmCompletionRequest, LlmCompletionResult } from '../llm/index.js';
import type { DegradationTracker, DegradedStatus } from '../degraded/index.js';
import type { ProposalRequest } from '../turn/index.js';
import { createNarrator } from './narrator.js';
import { NarratorError } from './errors.js';
import { PROPOSAL_JSON_CONTRACT } from './prompts.js';
import type { NarratorConfig } from './types.js';

const baseRequest: ProposalRequest = {
  turn: 1,
  phase: 'action',
  state: { gold: 100 },
  attempt: 1,
};

const validProposalText =
  '{"tags":["tavern"],"preconditions":[{"path":"gold","op":"gte","value":50}],"narration":"You buy a round.","effects":[{"path":"gold","op":"add","value":-50}]}';

/** A fake client that records every request and answers with a canned result. */
function fakeClient(
  answer: LlmCompletionResult | ((request: LlmCompletionRequest) => LlmCompletionResult),
): { client: LlmClient; calls: LlmCompletionRequest[] } {
  const calls: LlmCompletionRequest[] = [];
  return {
    calls,
    client: {
      async complete(request) {
        calls.push(request);
        return typeof answer === 'function' ? answer(request) : answer;
      },
    },
  };
}

/** A fake degradation tracker that records every report. */
function fakeTracker(): { tracker: DegradationTracker; reports: { trigger: string; detail?: string }[] } {
  const reports: { trigger: string; detail?: string }[] = [];
  const tracker: DegradationTracker = {
    report(trigger, detail) {
      reports.push({ trigger, ...(detail !== undefined ? { detail } : {}) });
      const status: DegradedStatus = { degraded: true, trigger, ...(detail !== undefined ? { detail } : {}) };
      return status;
    },
    resume() {
      return { degraded: false };
    },
    get status(): DegradedStatus {
      const last = reports[reports.length - 1];
      return last ? { degraded: true, ...last } : { degraded: false };
    },
  };
  return { tracker, reports };
}

const prompts = {
  system: 'You are the grumpy keeper of the Rusty Tankard.',
  directive: (request: ProposalRequest) => `Narrate the ${request.phase} scene.`,
};

function captureNarratorError(fn: () => unknown): NarratorError {
  try {
    fn();
  } catch (error) {
    if (error instanceof NarratorError) {
      return error;
    }
    throw error;
  }
  throw new Error('expected the call to throw NarratorError');
}

describe('construction', () => {
  it('rejects invalid configuration with INVALID_CONFIG', () => {
    const { client } = fakeClient({ ok: true, text: '{}' });
    for (const bad of [
      {} as NarratorConfig,
      { prompts } as unknown as NarratorConfig,
      { client, prompts: {} as unknown as typeof prompts },
      { client, prompts: { ...prompts, system: '' } },
      { client, prompts: { ...prompts, directive: 42 as unknown as typeof prompts.directive } },
      { client, prompts, maxTokens: 0 },
      { client, prompts, maxTokens: 1.5 },
      { client, prompts, temperature: -1 },
      { client, prompts, degradation: {} as unknown as DegradationTracker },
    ]) {
      expect(captureNarratorError(() => createNarrator(bad)).code).toBe('INVALID_CONFIG');
    }
  });
});

describe('one completion per attempt', () => {
  it('makes exactly one call and resolves with the extracted candidate', async () => {
    const { client, calls } = fakeClient({ ok: true, text: validProposalText });
    const narrator = createNarrator({ client, prompts });
    const candidate = await narrator.propose(baseRequest);
    expect(calls).toHaveLength(1);
    expect(candidate).toEqual({
      tags: ['tavern'],
      preconditions: [{ path: 'gold', op: 'gte', value: 50 }],
      narration: 'You buy a round.',
      effects: [{ path: 'gold', op: 'add', value: -50 }],
    });
  });

  it('assembles game voice, engine contract, directive, and state', async () => {
    const { client, calls } = fakeClient({ ok: true, text: validProposalText });
    const narrator = createNarrator({ client, prompts });
    await narrator.propose(baseRequest);

    const [system, user] = calls[0]!.messages;
    expect(system.role).toBe('system');
    expect(system.content).toContain(prompts.system);
    expect(system.content).toContain(PROPOSAL_JSON_CONTRACT);
    expect(user.role).toBe('user');
    expect(user.content).toContain('Narrate the action scene.');
    expect(user.content).toContain(JSON.stringify(baseRequest.state));
  });

  it('carries the previous rejection reasons on a retry', async () => {
    const { client, calls } = fakeClient({ ok: true, text: validProposalText });
    const narrator = createNarrator({ client, prompts });
    await narrator.propose({
      ...baseRequest,
      attempt: 2,
      previousReasons: ['preconditions[0] failed: expected gold gte 999, got 100'],
    });
    const user = calls[0]!.messages[1]!;
    expect(user.content).toContain('Your previous proposal was rejected:');
    expect(user.content).toContain('- preconditions[0] failed: expected gold gte 999, got 100');
  });

  it('is stateless: identical requests produce identical prompts', async () => {
    const { client, calls } = fakeClient({ ok: true, text: validProposalText });
    const narrator = createNarrator({ client, prompts });
    await narrator.propose(baseRequest);
    await narrator.propose(baseRequest);
    expect(calls).toHaveLength(2);
    expect(calls[0]).toEqual(calls[1]);
  });

  it('forwards configured completion options', async () => {
    const { client, calls } = fakeClient({ ok: true, text: validProposalText });
    const narrator = createNarrator({ client, prompts, maxTokens: 300, temperature: 0.4 });
    await narrator.propose(baseRequest);
    expect(calls[0]!.maxTokens).toBe(300);
    expect(calls[0]!.temperature).toBe(0.4);

    const { client: plainClient, calls: plainCalls } = fakeClient({ ok: true, text: '{}' });
    const plain = createNarrator({ client: plainClient, prompts });
    await plain.propose(baseRequest);
    expect(plainCalls[0]!.maxTokens).toBeUndefined();
    expect(plainCalls[0]!.temperature).toBeUndefined();
  });
});

describe('the gate is the sanitizer', () => {
  it('returns a near-miss candidate unmodified for the gate to reject', async () => {
    const nearMiss = '{"tags":["tavern"],"narration":"Preconditions and effects are missing."}';
    const { client } = fakeClient({ ok: true, text: nearMiss });
    const narrator = createNarrator({ client, prompts });
    const candidate = await narrator.propose(baseRequest);
    expect(candidate).toEqual(JSON.parse(nearMiss));
  });
});

describe('failure taxonomy', () => {
  it('a transport failure declines and reports llm_down with detail', async () => {
    const { client } = fakeClient({ ok: false, kind: 'http', detail: 'LLM HTTP 502: down' });
    const { tracker, reports } = fakeTracker();
    const narrator = createNarrator({ client, prompts, degradation: tracker });
    await expect(narrator.propose(baseRequest)).resolves.toBeNull();
    expect(reports).toEqual([{ trigger: 'llm_down', detail: 'LLM HTTP 502: down' }]);
  });

  it('each transport kind reports llm_down; a rejecting client is a transport failure', async () => {
    for (const kind of ['http', 'network', 'empty'] as const) {
      const { client } = fakeClient({ ok: false, kind, detail: `kind: ${kind}` });
      const { tracker, reports } = fakeTracker();
      const narrator = createNarrator({ client, prompts, degradation: tracker });
      await expect(narrator.propose(baseRequest)).resolves.toBeNull();
      expect(reports).toEqual([{ trigger: 'llm_down', detail: `kind: ${kind}` }]);
    }

    const rejecting: LlmClient = {
      complete: () => Promise.reject(new Error('socket hung up')),
    };
    const { tracker, reports } = fakeTracker();
    const narrator = createNarrator({ client: rejecting, prompts, degradation: tracker });
    await expect(narrator.propose(baseRequest)).resolves.toBeNull();
    expect(reports).toEqual([{ trigger: 'llm_down', detail: 'LLM client rejected: socket hung up' }]);
  });

  it('a refusal declines without touching the tracker', async () => {
    const { client } = fakeClient({ ok: true, text: "I can't help with that." });
    const { tracker, reports } = fakeTracker();
    const narrator = createNarrator({ client, prompts, degradation: tracker });
    await expect(narrator.propose(baseRequest)).resolves.toBeNull();
    expect(reports).toEqual([]);
  });

  it('unparseable output declines without touching the tracker', async () => {
    const { client } = fakeClient({ ok: true, text: 'The goblin lunges across the room!' });
    const { tracker, reports } = fakeTracker();
    const narrator = createNarrator({ client, prompts, degradation: tracker });
    await expect(narrator.propose(baseRequest)).resolves.toBeNull();
    expect(reports).toEqual([]);
  });

  it('without a tracker the narrator still declines, never throwing', async () => {
    const failing: LlmClient = { complete: () => Promise.reject(new Error('boom')) };
    const narrator = createNarrator({ client: failing, prompts });
    await expect(narrator.propose(baseRequest)).resolves.toBeNull();
  });
});
