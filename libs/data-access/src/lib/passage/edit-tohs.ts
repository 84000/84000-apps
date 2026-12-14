import type { DataClient } from '../types';
import type { PassageEdit } from './edits';

/**
 * Why the tohs the adds in `edits` name cannot be used, or `undefined` when
 * each is one of the work's tohs as stored (`toh772`, not `Toh 772`).
 */
export const checkEditTohs = async ({
  client,
  workUuid,
  edits,
}: {
  client: DataClient;
  workUuid: string;
  edits: PassageEdit[];
}): Promise<string | undefined> => {
  const named = [
    ...new Set(
      edits.flatMap((edit) =>
        edit.op === 'add-annotation' ? (edit.toh ?? []) : [],
      ),
    ),
  ];
  if (named.length === 0) {
    return undefined;
  }

  const { data, error } = await client
    .from('work_toh')
    .select('toh_clean')
    .eq('work_uuid', workUuid);
  if (error) {
    return `Failed to read the work's tohs: ${error.message}`;
  }
  const tohs = new Set(
    ((data ?? []) as { toh_clean: string | null }[]).flatMap(({ toh_clean }) =>
      toh_clean ? [toh_clean] : [],
    ),
  );
  const unknown = named.filter((toh) => !tohs.has(toh));
  if (unknown.length === 0) {
    return undefined;
  }
  const listed = unknown.map((toh) => JSON.stringify(toh)).join(', ');
  const known = [...tohs].sort().join(', ') || 'none';
  return `add-annotation toh ${listed} is not one of this work's tohs (${known}).`;
};
