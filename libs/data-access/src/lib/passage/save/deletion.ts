import type { PassageReferences } from '../references';
import type { AnnotationWriteRow } from './types';

/**
 * Why a delete cannot go ahead, or null when it can: a `folio_annotations`
 * row naming a deleted passage blocks it, as its foreign key has no
 * `ON DELETE` action.
 */
export const folioAnnotationBlock = (
  references: PassageReferences,
  deleted: readonly { uuid: string; label: string }[],
): string | null => {
  const counts = new Map<string, number>();
  for (const { target } of references.folioAnnotations) {
    counts.set(target, (counts.get(target) ?? 0) + 1);
  }
  if (!counts.size) return null;
  const labels = new Map(deleted.map((row) => [row.uuid, row.label]));
  const named = [...counts].map(
    ([uuid, count]) =>
      `passage ${labels.get(uuid) || uuid} (${count} folio annotation${count === 1 ? '' : 's'})`,
  );
  return `Cannot delete ${named.join(', ')}: folio annotations of the Tibetan source point at ${named.length === 1 ? 'it' : 'them'}, and must be moved or removed first`;
};

const citesAny = (row: AnnotationWriteRow, deleted: Set<string>) =>
  row.type === 'end-note-link' &&
  row.content.some((entry) =>
    deleted.has((entry as { uuid?: string })?.uuid ?? ''),
  );

/**
 * The endnote links a save removes because they cite a deleted passage, by
 * the content they will have once saved: a link this save sends is judged by
 * what it sends, so one retargeted away from the deleted note is kept and one
 * newly pointed at it goes. A link that goes is not written.
 */
export const planEndNoteCleanup = ({
  storedReferences,
  upserts,
  unchanged,
  stored,
  deletedPassageUuids,
}: {
  /** Stored links that cite a deleted passage. */
  storedReferences: readonly string[];
  upserts: AnnotationWriteRow[];
  /** The annotations the save sends unchanged. */
  unchanged: AnnotationWriteRow[];
  /** Uuids of the stored annotations of the saved passages. */
  stored: Set<string>;
  deletedPassageUuids: readonly string[];
}): { upserts: AnnotationWriteRow[]; deletes: string[] } => {
  const deleted = new Set(deletedPassageUuids);
  if (deleted.size === 0) return { upserts, deletes: [] };
  const sent = [...upserts, ...unchanged];
  const sentByUuid = new Map(sent.map((row) => [row.uuid, row]));
  const goes = new Set([
    ...storedReferences.filter((uuid) => {
      const row = sentByUuid.get(uuid);
      return !row || citesAny(row, deleted);
    }),
    ...sent.filter((row) => citesAny(row, deleted)).map((row) => row.uuid),
  ]);
  const storedReferenceSet = new Set(storedReferences);
  return {
    upserts: upserts.filter((row) => !goes.has(row.uuid)),
    deletes: [...goes].filter(
      (uuid) => storedReferenceSet.has(uuid) || stored.has(uuid),
    ),
  };
};
