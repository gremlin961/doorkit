import { mkdir, mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { loadJournalFile, saveJournalFile } from './file.js';
import { reMaterialize } from './journal.js';
import {
  buildSessionJournal,
  captureJournalErrorAsync,
  initialSessionState,
  sessionReducer,
} from './test-support.js';
import type { Journal } from './journal.js';

describe('saveJournalFile / loadJournalFile', () => {
  let dir: string;
  let original: Journal;

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'doorkit-journal-'));
    original = buildSessionJournal();
  });

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it('round-trips a journal through a file', async () => {
    const path = join(dir, 'session.json');
    await saveJournalFile(original, path);
    const loaded = await loadJournalFile(path);
    expect(loaded.events).toEqual(original.events);
    expect(reMaterialize(loaded, sessionReducer, initialSessionState)).toEqual(
      reMaterialize(original, sessionReducer, initialSessionState),
    );
  });

  it('fails clearly on a missing file instead of returning an empty journal', async () => {
    const error = await captureJournalErrorAsync(loadJournalFile(join(dir, 'missing.json')));
    expect(error.code).toBe('FILE_NOT_FOUND');
    expect(error.message).toContain('missing.json');
  });

  it('leaves an existing journal intact when a save fails', async () => {
    const path = join(dir, 'session.json');
    await saveJournalFile(original, path);
    // Block the temp write: a directory where the temp file would go.
    await mkdir(`${path}.tmp`);
    const blocked = buildSessionJournal();
    blocked.append('state.delta', { hp: 1, cause: 'heal' });
    await expect(saveJournalFile(blocked, path)).rejects.toThrow();
    const loaded = await loadJournalFile(path);
    expect(loaded.events).toEqual(original.events);
  });

  it('leaves no temp file behind after a successful save', async () => {
    const path = join(dir, 'session.json');
    await saveJournalFile(original, path);
    const entries = await readdir(dir);
    expect(entries).toEqual(['session.json']);
  });
});
