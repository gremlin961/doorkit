/**
 * Tests for NPC prompt assembly: the game's world voice, the NPC's
 * dossier persona, the engine's behavior framing, and the engine's shared
 * JSON contract in the system prompt; the behavior directive, the state
 * JSON, and the previous rejection reasons in the user prompt.
 */
import { describe, expect, it } from 'vitest';
import { PROPOSAL_JSON_CONTRACT } from '../proposal/index.js';
import type { ProposalRequest } from '../turn/index.js';
import { BEHAVIOR_FRAMING, buildNpcSystemPrompt, buildNpcUserPrompt } from './prompts.js';

const request: ProposalRequest = {
  turn: 7,
  phase: 'goblin-action',
  state: { gold: 100, hp: 10, npcs: { goblin: { mood: 'hostile' } } },
  attempt: 1,
};

describe('buildNpcSystemPrompt', () => {
  it('carries the world voice, the dossier, the framing, and the shared contract', () => {
    const prompt = buildNpcSystemPrompt(
      'The Rusty Tankard, late evening. The party has just kicked down the door.',
      'Grask the goblin. Snarls in short sentences. Wants the shiny knife. Never fights fair.',
    );
    expect(prompt).toContain(
      'The Rusty Tankard, late evening. The party has just kicked down the door.',
    );
    expect(prompt).toContain(
      'Grask the goblin. Snarls in short sentences. Wants the shiny knife. Never fights fair.',
    );
    expect(prompt).toContain(BEHAVIOR_FRAMING);
    expect(prompt).toContain(PROPOSAL_JSON_CONTRACT);
  });

  it('orders the blocks: world voice, dossier, framing, contract', () => {
    const prompt = buildNpcSystemPrompt('WORLD', 'DOSSIER');
    expect(prompt.indexOf('WORLD')).toBeLessThan(prompt.indexOf('DOSSIER'));
    expect(prompt.indexOf('DOSSIER')).toBeLessThan(prompt.indexOf(BEHAVIOR_FRAMING));
    expect(prompt.indexOf(BEHAVIOR_FRAMING)).toBeLessThan(prompt.indexOf(PROPOSAL_JSON_CONTRACT));
  });

  it('each dossier lands in its own prompt, never another NPC\'s', () => {
    const grask = buildNpcSystemPrompt('WORLD', 'Grask the goblin.');
    const marta = buildNpcSystemPrompt('WORLD', 'Marta the barkeep.');
    expect(grask).toContain('Grask the goblin.');
    expect(grask).not.toContain('Marta the barkeep.');
    expect(marta).toContain('Marta the barkeep.');
    expect(marta).not.toContain('Grask the goblin.');
  });

  it('the framing proposes attempts and defers outcomes to the engine', () => {
    expect(BEHAVIOR_FRAMING).toContain('ATTEMPTS');
    expect(BEHAVIOR_FRAMING).toContain('The engine validates and bounds every effect');
    expect(BEHAVIOR_FRAMING).toContain('never declare outcomes');
  });

  it('the shared contract describes the proposal schema the gate enforces', () => {
    for (const fragment of [
      '"tags"',
      '"preconditions"',
      '"narration"',
      '"effects"',
      'kebab-case',
      '"set"',
      '"add"',
      'eq, ne, lt, lte, gt, gte',
      'exists, missing',
      '"quest.stage"',
    ]) {
      expect(PROPOSAL_JSON_CONTRACT).toContain(fragment);
    }
  });
});

describe('buildNpcUserPrompt', () => {
  it('carries the behavior directive and the state as JSON', () => {
    const prompt = buildNpcUserPrompt('Propose the goblin\'s behavior this phase.', request);
    expect(prompt).toContain('Propose the goblin\'s behavior this phase.');
    expect(prompt).toContain('Current game state (JSON):');
    expect(prompt).toContain(JSON.stringify(request.state));
  });

  it('dynamic NPC facts reach the prompt through the state JSON', () => {
    const prompt = buildNpcUserPrompt('Propose the goblin\'s behavior.', request);
    expect(prompt).toContain(JSON.stringify({ mood: 'hostile' }));
  });

  it('lists the previous rejection reasons on a retry', () => {
    const retry: ProposalRequest = {
      ...request,
      attempt: 2,
      previousReasons: [
        'preconditions[0] failed: expected gold gte 999, got 100',
        'narration exceeds cap: 500 chars > 200',
      ],
    };
    const prompt = buildNpcUserPrompt('Propose the goblin\'s behavior.', retry);
    expect(prompt).toContain('Your previous proposal was rejected:');
    expect(prompt).toContain('- preconditions[0] failed: expected gold gte 999, got 100');
    expect(prompt).toContain('- narration exceeds cap: 500 chars > 200');
    expect(prompt).toContain('DIFFERENT');
  });

  it('omits the feedback section on a first attempt', () => {
    const prompt = buildNpcUserPrompt('Propose the goblin\'s behavior.', request);
    expect(prompt).not.toContain('rejected');
  });
});
