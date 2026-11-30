/**
 * Tests for prompt assembly: the game's voice plus the engine's JSON
 * contract in the system prompt; the directive, the state JSON, and the
 * previous rejection reasons in the user prompt.
 */
import { describe, expect, it } from 'vitest';
import type { ProposalRequest } from '../turn/index.js';
import { PROPOSAL_JSON_CONTRACT, buildSystemPrompt, buildUserPrompt } from './prompts.js';

const request: ProposalRequest = {
  turn: 7,
  phase: 'action',
  state: { gold: 100, hp: 10 },
  attempt: 1,
};

describe('buildSystemPrompt', () => {
  it('carries the game voice and the engine contract', () => {
    const prompt = buildSystemPrompt('You are the grumpy keeper of the Rusty Tankard.');
    expect(prompt).toContain('You are the grumpy keeper of the Rusty Tankard.');
    expect(prompt).toContain(PROPOSAL_JSON_CONTRACT);
  });

  it('the contract describes the proposal schema the gate enforces', () => {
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

describe('buildUserPrompt', () => {
  it('carries the directive and the state as JSON', () => {
    const prompt = buildUserPrompt('Narrate the tavern scene.', request);
    expect(prompt).toContain('Narrate the tavern scene.');
    expect(prompt).toContain('Current game state (JSON):');
    expect(prompt).toContain(JSON.stringify(request.state));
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
    const prompt = buildUserPrompt('Narrate the tavern scene.', retry);
    expect(prompt).toContain('Your previous proposal was rejected:');
    expect(prompt).toContain('- preconditions[0] failed: expected gold gte 999, got 100');
    expect(prompt).toContain('- narration exceeds cap: 500 chars > 200');
    expect(prompt).toContain('DIFFERENT');
  });

  it('omits the feedback section on a first attempt', () => {
    const prompt = buildUserPrompt('Narrate the tavern scene.', request);
    expect(prompt).not.toContain('rejected');
  });
});
