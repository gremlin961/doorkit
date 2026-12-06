import { describe, expect, it } from 'vitest';
import { DOORKIT_VERSION } from './index.js';
import {
  CONTENT_PROPOSAL_SCHEMA_VERSION,
  applyDeltaEvent,
  applyDegradedEvent,
  coreEventTypeDefinitions,
  createDegradationTracker,
  createEventTypeRegistry,
  createJournal,
  createNarrator,
  createNpcActor,
  createRandomness,
  createTurnLoop,
  createValidationGate,
  DICE_ROLLED,
  degradedEventDefinitions,
  LLM_DOWN,
  reMaterialize,
  turnEventDefinitions,
  validateContentProposal,
} from './index.js';
import type { DegradedStatus, EventReducer, JsonObject } from './index.js';
import type { LlmClient, LlmCompletionRequest } from './index.js';

describe('toolchain smoke', () => {
  it('runs vitest against strict-mode ESM TypeScript', () => {
    expect(DOORKIT_VERSION).toBeTypeOf('string');
  });
});

describe('event journal (package root export)', () => {
  it('exposes the journal API from the package root', () => {
    const journal = createJournal();
    const event = journal.append(DICE_ROLLED, { rolls: [6] });
    expect(event.seq).toBe(1);
    expect(journal.events).toEqual([event]);
  });
});

describe('randomness service (package root export)', () => {
  it('exposes the randomness API from the package root', () => {
    const journal = createJournal();
    const service = createRandomness({ seed: 'root-export', journal });
    const { rolls, total } = service.rollDice(2, 6);
    expect(rolls).toHaveLength(2);
    expect(total).toBe(rolls[0]! + rolls[1]!);
    expect(journal.events).toHaveLength(1);
    expect(journal.events[0]!.type).toBe(DICE_ROLLED);
  });
});

describe('content proposal schema (package root export)', () => {
  it('exposes the proposal schema and validator from the package root', () => {
    expect(CONTENT_PROPOSAL_SCHEMA_VERSION).toBe(1);
    const proposal = {
      tags: ['combat'],
      preconditions: [{ path: 'hp', op: 'gt', value: 0 }],
      narration: 'The goblin lunges.',
      effects: [{ path: 'hp', op: 'add', value: -2 }],
    };
    expect(validateContentProposal(proposal)).toEqual({ ok: true });
  });
});

describe('validation gate (package root export)', () => {
  it('exposes the gate from the package root and journals its decision', () => {
    const journal = createJournal();
    const gate = createValidationGate({ journal });
    const decision = gate.evaluate(
      {
        tags: ['combat'],
        preconditions: [{ path: 'hp', op: 'gt', value: 0 }],
        narration: 'The goblin lunges.',
        effects: [{ path: 'hp', op: 'add', value: -2 }],
      },
      { hp: 10 },
    );
    expect(decision.accepted).toBe(true);
    expect(journal.events).toHaveLength(1);
    expect(journal.events[0]!.type).toBe('content.accepted');
  });
});

describe('turn loop (package root export)', () => {
  it('exposes the loop from the package root and runs a declared turn', async () => {
    const journal = createJournal(
      createEventTypeRegistry([...coreEventTypeDefinitions, ...turnEventDefinitions]),
    );
    const loop = createTurnLoop({ journal, gate: createValidationGate({ journal }) });
    const result = await loop.runTurn({
      turn: 1,
      phases: ['action'],
      state: { gold: 100 },
      source: () => ({
        tags: ['tavern'],
        preconditions: [{ path: 'gold', op: 'gte', value: 50 }],
        narration: 'You buy the room a round.',
        effects: [{ path: 'gold', op: 'add', value: -50 }],
      }),
    });
    expect(result.state).toEqual({ gold: 50 });
    expect(result.phases[0]!.status).toBe('completed');
    expect(journal.events.map((event) => event.type)).toEqual([
      'turn.started',
      'content.accepted',
      'state.delta',
      'turn.phase_completed',
    ]);
  });
});

describe('degraded mode (package root export)', () => {
  it('exposes the tracker from the package root and journals transitions', () => {
    const journal = createJournal(
      createEventTypeRegistry([
        ...coreEventTypeDefinitions,
        ...turnEventDefinitions,
        ...degradedEventDefinitions,
      ]),
    );
    const tracker = createDegradationTracker({ journal });
    tracker.report(LLM_DOWN, 'endpoint unreachable');
    expect(tracker.status).toEqual({ degraded: true, trigger: 'llm_down', detail: 'endpoint unreachable' });
    expect(journal.events.map((event) => event.type)).toEqual(['degraded.entered']);
    tracker.resume();
    expect(tracker.status).toEqual({ degraded: false });
    expect(journal.events.map((event) => event.type)).toEqual(['degraded.entered', 'degraded.exited']);
  });

  it('replay composes delta and degraded folds to re-materialize live play', async () => {
    const journal = createJournal(
      createEventTypeRegistry([
        ...coreEventTypeDefinitions,
        ...turnEventDefinitions,
        ...degradedEventDefinitions,
      ]),
    );
    const tracker = createDegradationTracker({ journal });
    const loop = createTurnLoop({ journal, gate: createValidationGate({ journal }) });
    const routine = {
      tags: ['fallback'],
      preconditions: [],
      narration: 'The usual routine, without flourish.',
      effects: [{ path: 'gold', op: 'add', value: -10 }],
    };

    // Live play: a normal turn, degradation reported, then a degraded turn
    // on fallback content. The tracker's status is the game's to compose —
    // here the composed reducer below carries it as session state.
    let state: JsonObject = { gold: 100 };
    state = (await loop.runTurn({ turn: 1, phases: ['action'], state, source: () => routine })).state;
    tracker.report(LLM_DOWN, 'endpoint unreachable');
    state = (await loop.runTurn({ turn: 2, phases: ['action'], state, source: () => routine })).state;

    // Replay: fold every event through one composed game reducer. The
    // game's session state carries the gold total and the degraded status.
    interface SessionState {
      gold: number;
      degraded: DegradedStatus;
    }
    const reducer: EventReducer<SessionState> = (current, event) => {
      const degraded = applyDegradedEvent(current.degraded, event);
      const goldAfter = applyDeltaEvent({ gold: current.gold }, event);
      return {
        gold: typeof goldAfter.gold === 'number' ? goldAfter.gold : current.gold,
        degraded,
      };
    };
    const replayed = reMaterialize(journal, reducer, { gold: 100, degraded: { degraded: false } });
    expect(replayed.degraded).toEqual(tracker.status);
    expect(replayed.gold).toBe(state.gold);
  });
});

describe('narrator service (package root export)', () => {
  /** A journal with every event type the assembled game needs. */
  function createGameJournal() {
    return createJournal(
      createEventTypeRegistry([
        ...coreEventTypeDefinitions,
        ...turnEventDefinitions,
        ...degradedEventDefinitions,
      ]),
    );
  }

  /** A fake client serving a scripted sequence of completion texts. */
  function scriptedClient(...texts: string[]): { client: LlmClient; calls: LlmCompletionRequest[] } {
    const calls: LlmCompletionRequest[] = [];
    const queue = [...texts];
    return {
      calls,
      client: {
        async complete(request) {
          calls.push(request);
          return { ok: true, text: queue.shift() ?? '{}' };
        },
      },
    };
  }

  const prompts = {
    system: 'You are the grumpy keeper of the Rusty Tankard.',
    directive: (request: { phase: string }) => `Narrate the ${request.phase} scene.`,
  };

  const validProposalText =
    '{"tags":["tavern"],"preconditions":[{"path":"gold","op":"gte","value":50}],"narration":"You buy the room a round.","effects":[{"path":"gold","op":"add","value":-50}]}';

  it('narrates a turn through the pipeline — narrator, gate, applied delta — and replays from the journal', async () => {
    const journal = createGameJournal();
    const tracker = createDegradationTracker({ journal });
    const gate = createValidationGate({ journal });
    const loop = createTurnLoop({ journal, gate });
    const { client } = scriptedClient(validProposalText);
    const narrator = createNarrator({ client, prompts, degradation: tracker });

    const result = await loop.runTurn({
      turn: 1,
      phases: ['action'],
      state: { gold: 100, hp: 10 },
      source: (request) => narrator.propose(request),
    });

    expect(result.phases[0]).toMatchObject({ status: 'completed', attempts: 1 });
    expect(result.state).toEqual({ gold: 50, hp: 10 });
    expect(journal.events.map((event) => event.type)).toEqual([
      'turn.started',
      'content.accepted',
      'state.delta',
      'turn.phase_completed',
    ]);

    // Replay: fold every event through one composed game reducer —
    // re-materialization of recorded facts, never re-simulation.
    interface SessionState {
      state: JsonObject;
      degraded: DegradedStatus;
    }
    const reducer: EventReducer<SessionState> = (current, event) => ({
      state: applyDeltaEvent(current.state, event),
      degraded: applyDegradedEvent(current.degraded, event),
    });
    const replayed = reMaterialize(journal, reducer, {
      state: { gold: 100, hp: 10 },
      degraded: { degraded: false },
    });
    expect(replayed.state).toEqual(result.state);
    expect(replayed.degraded).toEqual(tracker.status);
  });

  it('a near-miss candidate is rejected by the gate, and the retry prompt carries the reasons', async () => {
    const journal = createGameJournal();
    const gate = createValidationGate({ journal });
    const loop = createTurnLoop({ journal, gate });
    const nearMiss = '{"tags":["tavern"],"narration":"Preconditions and effects are missing."}';
    const { client, calls } = scriptedClient(nearMiss, validProposalText);
    const narrator = createNarrator({ client, prompts });

    const result = await loop.runTurn({
      turn: 1,
      phases: ['action'],
      state: { gold: 100 },
      source: (request) => narrator.propose(request),
    });

    expect(result.phases[0]).toMatchObject({ status: 'completed', attempts: 2 });
    expect(journal.events.filter((event) => event.type === 'content.rejected')).toHaveLength(1);
    const retryPrompt = calls[1]!.messages[1]!.content;
    expect(retryPrompt).toContain('Your previous proposal was rejected:');
    expect(retryPrompt).toContain('missing required field "preconditions"');
    expect(retryPrompt).toContain('missing required field "effects"');
  });

  it('an LLM-down narrator reports llm_down, skips the phase, and the degraded status is queryable', async () => {
    const journal = createGameJournal();
    const tracker = createDegradationTracker({ journal });
    const gate = createValidationGate({ journal });
    const loop = createTurnLoop({ journal, gate });
    const downClient: LlmClient = {
      complete: () => Promise.resolve({ ok: false, kind: 'network', detail: 'connection refused' }),
    };
    const narrator = createNarrator({ client: downClient, prompts, degradation: tracker });

    const result = await loop.runTurn({
      turn: 2,
      phases: ['action'],
      state: { gold: 100 },
      source: (request) => narrator.propose(request),
    });

    expect(result.phases[0]).toMatchObject({
      status: 'skipped',
      attempts: 3,
      reasons: ['source returned no proposal'],
    });
    // Each failed attempt reported llm_down — every report is a fact.
    expect(tracker.status).toEqual({ degraded: true, trigger: 'llm_down', detail: 'connection refused' });
    expect(journal.events.filter((event) => event.type === 'degraded.entered')).toHaveLength(3);
    expect(journal.events.map((event) => event.type)).toEqual([
      'turn.started',
      'degraded.entered',
      'degraded.entered',
      'degraded.entered',
      'turn.phase_skipped',
    ]);
    expect(journal.events.some((event) => event.type === 'state.delta')).toBe(false);
  });
});

describe('npc-actor service (package root export)', () => {
  /** A journal with every event type the assembled game needs. */
  function createGameJournal() {
    return createJournal(
      createEventTypeRegistry([
        ...coreEventTypeDefinitions,
        ...turnEventDefinitions,
        ...degradedEventDefinitions,
      ]),
    );
  }

  /** A fake client serving a scripted sequence of completion texts. */
  function scriptedClient(...texts: string[]): { client: LlmClient; calls: LlmCompletionRequest[] } {
    const calls: LlmCompletionRequest[] = [];
    const queue = [...texts];
    return {
      calls,
      client: {
        async complete(request) {
          calls.push(request);
          return { ok: true, text: queue.shift() ?? '{}' };
        },
      },
    };
  }

  const worldVoice = 'The Rusty Tankard, late evening. The party has just kicked down the door.';
  const directive = (request: { phase: string }) => `Propose the ${request.phase} behavior.`;

  const graskDossier = 'Grask the goblin. Snarls in short sentences. Wants the shiny knife.';
  const martaDossier = 'Marta the barkeep. Warm, weary, knows every rumor in town.';

  const graskBehaviorText =
    '{"tags":["goblin-ambush"],"preconditions":[],"narration":"Grask lunges at the torch.","effects":[{"path":"hp","op":"add","value":-2}]}';
  const martaBehaviorText =
    '{"tags":["tavern"],"preconditions":[],"narration":"Marta slides a pint down the bar.","effects":[{"path":"gold","op":"add","value":-5}]}';

  it('routes each NPC phase to its own actor; accepted behavior is applied, journaled, and replayed', async () => {
    const journal = createGameJournal();
    const tracker = createDegradationTracker({ journal });
    const gate = createValidationGate({ journal });
    const loop = createTurnLoop({ journal, gate });
    const graskClient = scriptedClient(graskBehaviorText);
    const martaClient = scriptedClient(martaBehaviorText);
    const grask = createNpcActor({
      client: graskClient.client,
      dossier: graskDossier,
      prompts: { system: worldVoice, directive },
      degradation: tracker,
    });
    const marta = createNpcActor({
      client: martaClient.client,
      dossier: martaDossier,
      prompts: { system: worldVoice, directive },
      degradation: tracker,
    });
    // The game's routing: one plain source function, phase → actor.
    const actors = new Map([
      ['goblin-action', grask],
      ['marta-action', marta],
    ]);

    const result = await loop.runTurn({
      turn: 1,
      phases: ['goblin-action', 'marta-action'],
      state: { gold: 100, hp: 10 },
      source: (request) => actors.get(request.phase)!.propose(request),
    });

    expect(result.phases[0]).toMatchObject({ status: 'completed', attempts: 1 });
    expect(result.phases[1]).toMatchObject({ status: 'completed', attempts: 1 });
    expect(result.state).toEqual({ gold: 95, hp: 8 });
    expect(journal.events.map((event) => event.type)).toEqual([
      'turn.started',
      'content.accepted',
      'state.delta',
      'turn.phase_completed',
      'content.accepted',
      'state.delta',
      'turn.phase_completed',
    ]);

    // Each NPC spoke with its own persona: the dossier is config, the
    // request named no NPC.
    expect(graskClient.calls[0]!.messages[0]!.content).toContain(graskDossier);
    expect(graskClient.calls[0]!.messages[0]!.content).not.toContain(martaDossier);
    expect(martaClient.calls[0]!.messages[0]!.content).toContain(martaDossier);
    expect(martaClient.calls[0]!.messages[0]!.content).not.toContain(graskDossier);

    // Replay: fold every event through one composed game reducer —
    // re-materialization of recorded facts, never re-simulation.
    const replayed = reMaterialize(journal, (current, event) => applyDeltaEvent(current, event), {
      gold: 100,
      hp: 10,
    });
    expect(replayed).toEqual(result.state);
  });

  it('a near-miss behavior candidate is rejected by the gate, and the retry prompt carries the reasons', async () => {
    const journal = createGameJournal();
    const gate = createValidationGate({ journal });
    const loop = createTurnLoop({ journal, gate });
    const nearMiss = '{"tags":["goblin-ambush"],"narration":"Preconditions and effects are missing."}';
    const { client, calls } = scriptedClient(nearMiss, graskBehaviorText);
    const grask = createNpcActor({
      client,
      dossier: graskDossier,
      prompts: { system: worldVoice, directive },
    });

    const result = await loop.runTurn({
      turn: 1,
      phases: ['goblin-action'],
      state: { gold: 100, hp: 10 },
      source: (request) => grask.propose(request),
    });

    expect(result.phases[0]).toMatchObject({ status: 'completed', attempts: 2 });
    expect(journal.events.filter((event) => event.type === 'content.rejected')).toHaveLength(1);
    const retryPrompt = calls[1]!.messages[1]!.content;
    expect(retryPrompt).toContain('Your previous proposal was rejected:');
    expect(retryPrompt).toContain('missing required field "preconditions"');
    expect(retryPrompt).toContain('missing required field "effects"');
  });

  it('an LLM-down actor reports llm_down, skips the phase, and the degraded status is queryable', async () => {
    const journal = createGameJournal();
    const tracker = createDegradationTracker({ journal });
    const gate = createValidationGate({ journal });
    const loop = createTurnLoop({ journal, gate });
    const downClient: LlmClient = {
      complete: () => Promise.resolve({ ok: false, kind: 'network', detail: 'connection refused' }),
    };
    const grask = createNpcActor({
      client: downClient,
      dossier: graskDossier,
      prompts: { system: worldVoice, directive },
      degradation: tracker,
    });

    const result = await loop.runTurn({
      turn: 2,
      phases: ['goblin-action'],
      state: { gold: 100, hp: 10 },
      source: (request) => grask.propose(request),
    });

    expect(result.phases[0]).toMatchObject({
      status: 'skipped',
      attempts: 3,
      reasons: ['source returned no proposal'],
    });
    // Each failed attempt reported llm_down — every report is a fact.
    expect(tracker.status).toEqual({ degraded: true, trigger: 'llm_down', detail: 'connection refused' });
    expect(journal.events.filter((event) => event.type === 'degraded.entered')).toHaveLength(3);
    expect(journal.events.map((event) => event.type)).toEqual([
      'turn.started',
      'degraded.entered',
      'degraded.entered',
      'degraded.entered',
      'turn.phase_skipped',
    ]);
    expect(journal.events.some((event) => event.type === 'state.delta')).toBe(false);
  });
});
