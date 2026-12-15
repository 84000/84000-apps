import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import type { GlossaryInstanceRejection } from '@eightyfourthousand/data-access/ops';

/** A span the editor rejected, as the work's rejections file holds it. */
export type Rejection = GlossaryInstanceRejection;

/**
 * Where a work's remembered rejections live: its folder, the parent of its
 * snapshot's `<generated>/<toh>/` folder, unless `given` names another file.
 */
export const rejectionsPath = (snap: string, given?: string) =>
  given
    ? resolve(given)
    : join(resolve(snap), '..', '..', 'glossary-rejections.json');

export function readRejections(path: string): Rejection[] {
  if (!existsSync(path)) return [];
  try {
    return JSON.parse(readFileSync(path, 'utf8')).rejections ?? [];
  } catch (e) {
    throw new Error(
      `${path} is not readable (${e instanceof Error ? e.message : e}); fix or delete it`,
    );
  }
}

/** Add `added` to the rejections in `path`, keeping the ones already there. */
export function saveRejections(
  path: string,
  remembered: Rejection[],
  added: Rejection[],
) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(
    path,
    JSON.stringify(
      { version: 1, rejections: [...remembered, ...added] },
      null,
      1,
    ),
  );
}
