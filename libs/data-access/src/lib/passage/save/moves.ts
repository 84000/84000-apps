import type { DataClient, Passage } from '../../types';
import { editorTabOf } from './editor-tab';
import { readLabelIndex } from './labels';
import { readExistingPassages } from './reads';
import type { ExistingPassageRow } from './diff';
import type { LabelRow } from './labels';
import type { NewPassageAnchor, PassageAnchor, StepError } from './types';
import { anchorUuid } from './editor-tab';

/**
 * Checks a save's moves against its own input, before anything is read: each
 * moved passage is in the save, and no anchor moves, is created or deleted
 * by it. A moved passage is anchored on a passage that stays where it is, so
 * the sort the save reads for the anchor is where the passage goes.
 */
export const checkMoveShape = ({
  passages,
  deletedUuids,
  moves,
  anchors = {},
}: {
  passages: Passage[];
  deletedUuids: string[];
  moves: Record<string, PassageAnchor>;
  anchors?: Record<string, NewPassageAnchor>;
}): string | null => {
  const inSave = new Set(passages.map((passage) => passage.uuid));
  const deleted = new Set(deletedUuids);
  for (const [uuid, anchor] of Object.entries(moves)) {
    if (!inSave.has(uuid)) {
      return `moved passage ${uuid} is not in the save`;
    }
    const target = anchor && anchorUuid(anchor);
    if (!target) return `moved passage ${uuid} has no anchor`;
    if (target === uuid) return `passage ${uuid} is anchored on itself`;
    if (target in moves) {
      return `passage ${uuid} is anchored on ${target}, which also moves`;
    }
    if (target in anchors) {
      return `passage ${uuid} is anchored on ${target}, which the save creates`;
    }
    if (deleted.has(target)) {
      return `passage ${uuid} is anchored on ${target}, which the save deletes`;
    }
  }
  // A new passage is placed by its anchor's stored sort too.
  for (const [uuid, anchor] of Object.entries(anchors)) {
    const target = anchor && anchorUuid(anchor);
    if (target && target in moves) {
      return `new passage ${uuid} is anchored on ${target}, which moves`;
    }
  }
  return null;
};

/**
 * Checks each move against stored rows: the moved passage is stored and was
 * not created by this save (a new passage needs no move), and its anchor is a
 * stored passage of the same work, shown in the same editor tab, and it takes
 * what is stored with it, less what the save deletes. A move never
 * changes a passage's type, so it never crosses tabs. An anchor no longer
 * stored was deleted elsewhere, which is a conflict rather than a bad save.
 */
export const checkMoves = async ({
  client,
  moves,
  passages,
  existingRows,
  deletedUuids = [],
}: {
  client: DataClient;
  moves: Record<string, PassageAnchor>;
  passages: Passage[];
  existingRows: ExistingPassageRow[];
  deletedUuids?: string[];
}): Promise<
  { data: true } | StepError | { error: string; conflict: string[] }
> => {
  const stored = new Map(existingRows.map((row) => [row.uuid, row]));
  const sent = new Map(passages.map((passage) => [passage.uuid, passage]));
  const targets = [...new Set(Object.values(moves).map(anchorUuid))];
  const read = await readExistingPassages(
    client,
    targets.filter((uuid) => !stored.has(uuid)),
  );
  if ('error' in read) return read;
  read.data.forEach((row) => stored.set(row.uuid, row));

  for (const [uuid, anchor] of Object.entries(moves)) {
    const row = stored.get(uuid);
    if (!row) return { error: `moved passage ${uuid} is not stored` };
    const target = stored.get(anchorUuid(anchor));
    if (!target) {
      return {
        error: `passage ${uuid} is anchored on ${anchorUuid(anchor)}, which is no longer stored`,
        conflict: [anchorUuid(anchor)],
      };
    }
    if (target.work_uuid !== row.work_uuid) {
      return {
        error: `passage ${uuid} is anchored on ${target.uuid}, which is in another work`,
      };
    }
    const tab = editorTabOf(target.type);
    const types = [row.type, sent.get(uuid)?.type ?? row.type];
    if (types.some((type) => editorTabOf(type) !== tab)) {
      return {
        error: `passage ${uuid} is anchored on ${target.uuid}, which is in another tab`,
      };
    }
  }
  return checkUnitsMove(client, moves, stored, new Set(deletedUuids));
};

const isVariant = (a: LabelRow, b: LabelRow) =>
  a.label === b.label && !!a.toh && !!b.toh;

/**
 * Checks that a moved passage takes what is stored with it: its per-Toh
 * variants and the child passages labelled under it, which would otherwise be
 * left under another passage.
 */
const checkUnitsMove = async (
  client: DataClient,
  moves: Record<string, PassageAnchor>,
  stored: Map<string, ExistingPassageRow>,
  deleted: Set<string>,
): Promise<{ data: true } | StepError> => {
  const works = new Set(
    Object.keys(moves).map((uuid) => stored.get(uuid)?.work_uuid as string),
  );
  for (const work of works) {
    const read = await readLabelIndex(client, work);
    if ('error' in read) return read;
    const rows = read.data.filter((row) => !deleted.has(row.uuid));
    for (const [at, head] of rows.entries()) {
      if (!(head.uuid in moves)) continue;
      const tab = editorTabOf(head.type ?? '');
      const sameTab = (row: LabelRow | undefined) =>
        !!row && editorTabOf(row.type ?? '') === tab;
      const left = (row: LabelRow) =>
        row.uuid in moves
          ? null
          : `passage ${head.uuid} moves without ${row.uuid}, which goes with it`;
      for (let i = at - 1; sameTab(rows[i]) && isVariant(rows[i], head); i--) {
        const error = left(rows[i]);
        if (error) return { error };
      }
      for (let i = at + 1; sameTab(rows[i]); i++) {
        const row = rows[i];
        const child = row.label.startsWith(`${head.label}.`);
        if (!child && !isVariant(row, head)) break;
        const error = left(row);
        if (error) return { error };
      }
    }
  }
  return { data: true };
};
