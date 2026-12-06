/**
 * Tests for the NPC Actor: one completion per attempt, the candidate
 * passing through unmodified, the failure taxonomy (transport → llm_down
 * report; refusal and unparseable → plain declines), per-NPC identity
 * (one actor per NPC, dossier in config), statelessness, options
 * forwarding, and the typed construction boundary. Fully offline: every
 * client is an in-memory fake.
 */
import { describe, expect, it } from 'vitest';
import type { LlmClient, LlmCompletionRequest, LlmCompletionResult } from '../llm/index.js';
import type { DegradationTracker, DegradedStatus } from '../degraded/index.js';
import type { ProposalRequest } from '../turn/index.js';
import { PROPOSAL_JSON_CONTRACT } from '../proposal/index.js';
import { BEHAVIOR_FRAMING } from './prompts.js';
import { createNpcActor } from './npc-actor.js';
import { NpcActorError } from './errors.js';
import type { NpcActorConfig } from './types.js';

const baseRequest: ProposalRequest = {
  turn: 1,
  phase: 'goblin-action',
  state: { gold: 100, npcs: { goblin: { mood: 'hostile' } } },
  attempt: 1,
};

const validProposalText =
  '{"tags":["goblin-ambush"],"preconditions":[{"path":"npcs.goblin.mood","op":"eq","value":"hostile"}],"narration":"Grask lunges at the torch.","effects":[{"path":"hp","op":"add","value":-2}]}';

const graskPrompts = {
  system: 'The Rusty Tankard, late evening. The party has just kicked down the door.',
  directive: (request: ProposalRequest) => `Propose the ${request.phase} behavior.`,
};

const graskDossier = 'Grask the goblin. Snarls in short sentences. Wants the shiny knife.';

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

function captureNpcActorError(fn: () => unknown): NpcActorError {
  try {
    fn();
  } catch (error) {
    if (error instanceof NpcActorError) {
      return error;
    }
    throw error;
  }
  throw new Error('expected the call to throw NpcActorError');
}

describe('construction', () => {
  it('rejects invalid configuration with INVALID_CONFIG', () => {
    const { client } = fakeClient({ ok: true, text: '{}' });
    for (const bad of [
      {} as NpcActorConfig,
      { dossier: graskDossier, prompts: graskPrompts } as unknown as NpcActorConfig,
      { client, dossier: graskDossier, prompts: {} as unknown as typeof graskPrompts },
      { client, dossier: '', prompts: graskPrompts },
      { client, dossier: 42 as unknown as string, prompts: graskPrompts },
      { client, dossier: graskDossier, prompts: { ...graskPrompts, system: '' } },
      { client, dossier: graskDossier, prompts: { ...graskPrompts, directive: 42 as unknown as typeof graskPrompts.directive } },
      { client, dossier: graskDossier, prompts: graskPrompts, maxTokens: 0 },
      { client, dossier: graskDossier, prompts: graskPrompts, maxTokens: 1.5 },
      { client, dossier: graskDossier, prompts: graskPrompts, temperature: -1 },
      { client, dossier: graskDossier, prompts: graskPrompts, degradation: {} as unknown as DegradationTracker },
    ]) {
      expect(captureNpcActorError(() => createNpcActor(bad)).code).toBe('INVALID_CONFIG');
    }
  });
});

describe('one completion per attempt', () => {
  it('makes exactly one call and resolves with the extracted candidate', async () => {
    const { client, calls } = fakeClient({ ok: true, text: validProposalText });
    const actor = createNpcActor({ client, dossier: graskDossier, prompts: graskPrompts });
    const candidate = await actor.propose(baseRequest);
    expect(calls).toHaveLength(1);
    expect(candidate).toEqual({
      tags: ['goblin-ambush'],
      preconditions: [{ path: 'npcs.goblin.mood', op: 'eq', value: 'hostile' }],
      narration: 'Grask lunges at the torch.',
      effects: [{ path: 'hp', op: 'add', value: -2 }],
    });
  });

  it('assembles world voice, dossier, framing, shared contract, directive, and state', async () => {
    const { client, calls } = fakeClient({ ok: true, text: validProposalText });
    const actor = createNpcActor({ client, dossier: graskDossier, prompts: graskPrompts });
    await actor.propose(baseRequest);

    const [system, user] = calls[0]!.messages;
    expect(system.role).toBe('system');
    expect(system.content).toContain(graskPrompts.system);
    expect(system.content).toContain(graskDossier);
    expect(system.content).toContain(BEHAVIOR_FRAMING);
    expect(system.content).toContain(PROPOSAL_JSON_CONTRACT);
    expect(user.role).toBe('user');
    expect(user.content).toContain('Propose the goblin-action behavior.');
    expect(user.content).toContain(JSON.stringify(baseRequest.state));
  });

  it('serves the request with its configured dossier alone', async () => {
    const { client, calls } = fakeClient({ ok: true, text: validProposalText });
    const actor = createNpcActor({ client, dossier: graskDossier, prompts: graskPrompts });
    await actor.propose(baseRequest);
    const system = calls[0]!.messages[0]!;
    // The request names no NPC: the persona comes from config only.
    expect(system.content).toContain(graskDossier);
    expect(system.content).not.toContain('Marta the barkeep');
  });

  it('carries the previous rejection reasons on a retry', async () => {
    const { client, calls } = fakeClient({ ok: true, text: validProposalText });
    const actor = createNpcActor({ client, dossier: graskDossier, prompts: graskPrompts });
    await actor.propose({
      ...baseRequest,
      attempt: 2,
      previousReasons: ['preconditions[0] failed: expected npcs.goblin.mood eq "hostile", got "docile"'],
    });
    const user = calls[0]!.messages[1]!;
    expect(user.content).toContain('Your previous proposal was rejected:');
    expect(user.content).toContain(
      '- preconditions[0] failed: expected npcs.goblin.mood eq "hostile", got "docile"',
    );
  });

  it('is stateless: identical requests produce identical prompts', async () => {
    const { client, calls } = fakeClient({ ok: true, text: validProposalText });
    const actor = createNpcActor({ client, dossier: graskDossier, prompts: graskPrompts });
    await actor.propose(baseRequest);
    await actor.propose(baseRequest);
    expect(calls).toHaveLength(2);
    expect(calls[0]).toEqual(calls[1]);
  });

  it('forwards configured completion options', async () => {
    const { client, calls } = fakeClient({ ok: true, text: validProposalText });
    const actor = createNpcActor({
      client,
      dossier: graskDossier,
      prompts: graskPrompts,
      maxTokens: 300,
      temperature: 0.4,
    });
    await actor.propose(baseRequest);
    expect(calls[0]!.maxTokens).toBe(300);
    expect(calls[0]!.temperature).toBe(0.4);

    const { client: plainClient, calls: plainCalls } = fakeClient({ ok: true, text: '{}' });
    const plain = createNpcActor({ client: plainClient, dossier: graskDossier, prompts: graskPrompts });
    await plain.propose(baseRequest);
    expect(plainCalls[0]!.maxTokens).toBeUndefined();
    expect(plainCalls[0]!.temperature).toBeUndefined();
  });
});

describe('one actor per NPC', () => {
  it('two actors with different dossiers produce different system prompts for the same request', async () => {
    const martaPrompts = {
      system: graskPrompts.system,
      directive: graskPrompts.directive,
    };
    const martaDossier = 'Marta the barkeep. Warm, weary, knows every rumor in town.';
    const { client: graskClient, calls: graskCalls } = fakeClient({ ok: true, text: validProposalText });
    const { client: martaClient, calls: martaCalls } = fakeClient({ ok: true, text: validProposalText });
    const grask = createNpcActor({ client: graskClient, dossier: graskDossier, prompts: graskPrompts });
    const marta = createNpcActor({ client: martaClient, dossier: martaDossier, prompts: martaPrompts });

    await grask.propose(baseRequest);
    await marta.propose(baseRequest);

    const graskSystem = graskCalls[0]!.messages[0]!.content;
    const martaSystem = martaCalls[0]!.messages[0]!.content;
    expect(graskSystem).toContain(graskDossier);
    expect(graskSystem).not.toContain(martaDossier);
    expect(martaSystem).toContain(martaDossier);
    expect(martaSystem).not.toContain(graskDossier);
  });
});

describe('the gate is the sanitizer', () => {
  it('returns a near-miss candidate unmodified for the gate to reject', async () => {
    const nearMiss = '{"tags":["goblin-ambush"],"narration":"Preconditions and effects are missing."}';
    const { client } = fakeClient({ ok: true, text: nearMiss });
    const actor = createNpcActor({ client, dossier: graskDossier, prompts: graskPrompts });
    const candidate = await actor.propose(baseRequest);
    expect(candidate).toEqual(JSON.parse(nearMiss));
  });
});

describe('failure taxonomy', () => {
  it('a transport failure declines and reports llm_down with detail', async () => {
    const { client } = fakeClient({ ok: false, kind: 'http', detail: 'LLM HTTP 502: down' });
    const { tracker, reports } = fakeTracker();
    const actor = createNpcActor({ client, dossier: graskDossier, prompts: graskPrompts, degradation: tracker });
    await expect(actor.propose(baseRequest)).resolves.toBeNull();
    expect(reports).toEqual([{ trigger: 'llm_down', detail: 'LLM HTTP 502: down' }]);
  });

  it('each transport kind reports llm_down; a rejecting client is a transport failure', async () => {
    for (const kind of ['http', 'network', 'empty'] as const) {
      const { client } = fakeClient({ ok: false, kind, detail: `kind: ${kind}` });
      const { tracker, reports } = fakeTracker();
      const actor = createNpcActor({ client, dossier: graskDossier, prompts: graskPrompts, degradation: tracker });
      await expect(actor.propose(baseRequest)).resolves.toBeNull();
      expect(reports).toEqual([{ trigger: 'llm_down', detail: `kind: ${kind}` }]);
    }

    const rejecting: LlmClient = {
      complete: () => Promise.reject(new Error('socket hung up')),
    };
    const { tracker, reports } = fakeTracker();
    const actor = createNpcActor({ client: rejecting, dossier: graskDossier, prompts: graskPrompts, degradation: tracker });
    await expect(actor.propose(baseRequest)).resolves.toBeNull();
    expect(reports).toEqual([{ trigger: 'llm_down', detail: 'LLM client rejected: socket hung up' }]);
  });

  it('a refusal declines without touching the tracker', async () => {
    const { client } = fakeClient({ ok: true, text: "I can't help with that." });
    const { tracker, reports } = fakeTracker();
    const actor = createNpcActor({ client, dossier: graskDossier, prompts: graskPrompts, degradation: tracker });
    await expect(actor.propose(baseRequest)).resolves.toBeNull();
    expect(reports).toEqual([]);
  });

  it('unparseable output declines without touching the tracker', async () => {
    const { client } = fakeClient({ ok: true, text: 'Grask bares his teeth and says nothing the engine can parse!' });
    const { tracker, reports } = fakeTracker();
    const actor = createNpcActor({ client, dossier: graskDossier, prompts: graskPrompts, degradation: tracker });
    await expect(actor.propose(baseRequest)).resolves.toBeNull();
    expect(reports).toEqual([]);
  });

  it('without a tracker the actor still declines, never throwing', async () => {
    const failing: LlmClient = { complete: () => Promise.reject(new Error('boom')) };
    const actor = createNpcActor({ client: failing, dossier: graskDossier, prompts: graskPrompts });
    await expect(actor.propose(baseRequest)).resolves.toBeNull();
  });
});
