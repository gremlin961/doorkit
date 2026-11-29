/**
 * JSON-file persistence for journals — the fixed v1 medium (a plain JSON
 * file per session). Saves are atomic: the document is written to a temp
 * file beside the target and renamed over it, so a crash mid-write can
 * never truncate an existing journal.
 */
import { readFile, rename, writeFile } from 'node:fs/promises';
import { JournalError } from './errors.js';
import type { Journal } from './journal.js';
import { deserialize, serialize } from './serialize.js';
import type { EventTypeRegistry } from './types.js';

/** Suffix of the temporary file used during an atomic save. */
const TEMP_SUFFIX = '.tmp';

/**
 * Saves a journal to a plain JSON file, atomically: writes `${filePath}.tmp`
 * first, then renames it over `filePath`.
 */
export async function saveJournalFile(journal: Journal, filePath: string): Promise<void> {
  const tempPath = `${filePath}${TEMP_SUFFIX}`;
  await writeFile(tempPath, serialize(journal), 'utf8');
  await rename(tempPath, filePath);
}

/**
 * Loads a journal from a plain JSON file. A missing file raises
 * `FILE_NOT_FOUND` rather than returning an empty journal.
 */
export async function loadJournalFile(
  filePath: string,
  registry?: EventTypeRegistry,
): Promise<Journal> {
  let json: string;
  try {
    json = await readFile(filePath, 'utf8');
  } catch (cause) {
    if ((cause as NodeJS.ErrnoException).code === 'ENOENT') {
      throw new JournalError('FILE_NOT_FOUND', `journal file not found: ${filePath}`);
    }
    throw cause;
  }
  return deserialize(json, registry);
}
