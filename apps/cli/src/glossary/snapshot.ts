import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { StoredEntry } from './import/entry-diff';

/** What a glossary command needs from an unpacked draft snapshot. */
export interface DraftSnapshot {
  workUuid: string;
  tohs: string[];
  formatVersion: number;
  entries: StoredEntry[];
  /** sha256 of raw/glossary.jsonl, so a later command can tell it changed. */
  glossaryHash: string;
}

const readJson = <T>(path: string): T => JSON.parse(readFileSync(path, 'utf8'));

/**
 * The work's stored glossary entries from an unpacked snapshot `tree` (the
 * folder holding manifest.json and raw/glossary.jsonl). Refuses a published
 * or pre-3 snapshot, whose records lack the stored entry; `command` names
 * the command in that message.
 */
export function readDraftSnapshot(
  tree: string,
  command: string,
): DraftSnapshot {
  const manifestPath = join(tree, 'manifest.json');
  const path = join(tree, 'raw', 'glossary.jsonl');
  if (!existsSync(manifestPath) || !existsSync(path))
    throw new Error(
      `${tree} is not an unpacked work snapshot: give the folder holding manifest.json and raw/glossary.jsonl.`,
    );
  const manifest = readJson<{
    workUuid?: string;
    tohs?: string[];
    source?: string;
    formatVersion?: number;
  }>(manifestPath);
  const formatVersion = manifest.formatVersion ?? 0;
  if (manifest.source !== 'draft' || formatVersion < 3)
    throw new Error(
      `${tree} is a ${manifest.source ?? 'unknown'} snapshot in format ${manifest.formatVersion ?? '?'}: ${command} needs the work's draft snapshot in format 3 or later. Download it again.`,
    );
  if (!manifest.workUuid) throw new Error(`${manifestPath} names no work.`);
  const text = readFileSync(path, 'utf8');
  const entries = text
    .split('\n')
    .filter(Boolean)
    .map((l) => JSON.parse(l) as StoredEntry);
  if (entries.some((e) => !Array.isArray(e.names)))
    throw new Error(`${path} has entries without names: download it again.`);
  return {
    workUuid: manifest.workUuid,
    tohs: manifest.tohs ?? [],
    formatVersion,
    entries,
    glossaryHash: createHash('sha256').update(text).digest('hex'),
  };
}
