import { panelAndTabForContentType } from '../../panel-url';
import type { DataClient, Passage, PanelContentType } from '../../types';
import { readExistingPassages } from './reads';
import type { ExistingPassageRow } from './diff';
import type { NewPassageAnchor, PassageAnchor, StepError } from './types';

const anchorUuid = (anchor: PassageAnchor) =>
  'after' in anchor ? anchor.after : anchor.before;

/** The editor tab a passage of this type is shown in. */
export const editorTabOf = (type: string) =>
  panelAndTabForContentType(type as PanelContentType).tab;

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
 * stored passage of the same work, shown in the same editor tab. A move never
 * changes a passage's type, so it never crosses tabs.
 */
export const checkMoves = async ({
  client,
  moves,
  passages,
  existingRows,
}: {
  client: DataClient;
  moves: Record<string, PassageAnchor>;
  passages: Passage[];
  existingRows: ExistingPassageRow[];
}): Promise<{ data: true } | StepError> => {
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
        error: `passage ${uuid} is anchored on ${anchorUuid(anchor)}, which is not stored`,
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
  return { data: true };
};
