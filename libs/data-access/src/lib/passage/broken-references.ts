import type { DataClient } from '../types';

const PAGE_SIZE = 1000;

/**
 * A reference to a passage that no longer exists: an alignment row, or an
 * endnote link on a passage.
 */
export type BrokenPassageReference = {
  kind: 'alignment' | 'end-note-link';
  /** The alignment row or the annotation. */
  uuid: string;
  /** The missing passage. */
  target: string;
  /** The work it belongs to, when known. */
  workUuid: string | null;
  /** The work's Toh numbers, or the alignment's own. */
  toh: string | null;
  /** The passage holding an endnote link. Null for an alignment. */
  passageUuid: string | null;
  passageLabel: string | null;
  /** An alignment's folio range. */
  startFolio: string | null;
  endFolio: string | null;
};

type BrokenPassageReferenceRow = {
  kind: BrokenPassageReference['kind'];
  uuid: string;
  target: string;
  work_uuid: string | null;
  toh: string | null;
  passage_uuid: string | null;
  passage_label: string | null;
  start_folio: string | null;
  end_folio: string | null;
};

/**
 * Every alignment and endnote link, across the library, whose passage no
 * longer exists. Null when the read fails.
 */
export const getBrokenPassageReferences = async ({
  client,
}: {
  client: DataClient;
}): Promise<BrokenPassageReference[] | null> => {
  const rows: BrokenPassageReferenceRow[] = [];
  for (let offset = 0; ; offset += PAGE_SIZE) {
    const { data, error } = await client
      .rpc('get_broken_passage_references')
      .order('kind', { ascending: true })
      .order('uuid', { ascending: true })
      .range(offset, offset + PAGE_SIZE - 1);
    if (error) {
      console.error('Error reading broken passage references:', error);
      return null;
    }
    const page = (data ?? []) as BrokenPassageReferenceRow[];
    rows.push(...page);
    if (page.length < PAGE_SIZE) break;
  }
  return rows.map((row) => ({
    kind: row.kind,
    uuid: row.uuid,
    target: row.target,
    workUuid: row.work_uuid,
    toh: row.toh,
    passageUuid: row.passage_uuid,
    passageLabel: row.passage_label,
    startFolio: row.start_folio,
    endFolio: row.end_folio,
  }));
};
