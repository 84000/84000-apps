/**
 * @jest-environment node
 */
// Deleting passages through the save path, against a local Supabase: the
// references it reports, the folio-annotation block, the alignment that is
// detached from its passage, and what it leaves for other works. Live (see live.fixture.ts): creates its own works and removes
// them in afterAll.
import {
  Scratch,
  check,
  describeLive,
  serviceClient,
  signedInClient,
  uid,
} from '../../../live.fixture';
import type { DataClient, Passage } from '../../types';
import { getPassage } from '../read';
import { ReferenceRig } from '../passage-references.fixture';
import { savePassagesWithDeletions } from './save-passages';

describeLive('deleting passages that have references', () => {
  let db: DataClient;
  let editor: DataClient;
  let s: Scratch;
  let rig: ReferenceRig;
  let work: string;
  let toh: string;

  beforeAll(async () => {
    db = serviceClient();
    editor = signedInClient('editor');
    s = new Scratch(db);
    rig = new ReferenceRig(s);
    const made = await rig.workWithToh();
    work = made.work;
    toh = made.number;
  });

  afterAll(async () => {
    await rig?.cleanup();
    await s?.cleanup();
  });

  const exists = async (uuid: string) => {
    const { data, error } = await db
      .from('passages')
      .select('uuid')
      .eq('uuid', uuid);
    check(error, 'read passage');
    return (data ?? []).length === 1;
  };

  const contentOf = async (uuid: string) => {
    const { data, error } = await db
      .from('passages')
      .select('content')
      .eq('uuid', uuid)
      .single();
    check(error, 'read passage content');
    return data?.content as string;
  };

  const annotationExists = async (uuid: string) => {
    const { data, error } = await db
      .from('passage_annotations')
      .select('uuid, content')
      .eq('uuid', uuid);
    check(error, 'read annotation');
    return data ?? [];
  };

  const draftTouchedAt = async (workUuid: string) => {
    const { data, error } = await db
      .from('work_publish_status')
      .select('draft_touched_at')
      .eq('work_uuid', workUuid)
      .single();
    check(error, 'read work_publish_status');
    return new Date(data?.draft_touched_at as string).getTime();
  };

  type AlignmentRow = Record<string, unknown>;

  /** The alignment rows among `uuids` that still exist, in full. */
  const alignmentRows = async (uuids: string[]): Promise<AlignmentRow[]> => {
    const { data, error } = await db
      .from('folio_annotations_passage_alignments')
      .select('*')
      .in('uuid', uuids);
    check(error, 'read alignments');
    return (data ?? []) as AlignmentRow[];
  };

  /** The alignment rows among `uuids`, keyed by uuid. */
  const snapshotOf = async (uuids: string[]) => {
    const rows = await alignmentRows(uuids);
    expect(rows).toHaveLength(uuids.length);
    return Object.fromEntries(rows.map((r) => [r.uuid as string, r]));
  };

  /**
   * Each row in `before` still exists with its passage cleared and every
   * other column as it was, so a re-attach by `passage_xmlid` can match it.
   */
  const expectDetached = async (before: Record<string, AlignmentRow>) => {
    const after = await alignmentRows(Object.keys(before));
    expect(after).toHaveLength(Object.keys(before).length);
    for (const row of after) {
      const was = before[row.uuid as string];
      expect(was.passage_uuid).toBeTruthy();
      expect(was.passage_xmlid).toBeTruthy();
      expect(row.passage_uuid).toBeNull();
      expect(row).toEqual({ ...was, passage_uuid: null });
    }
  };

  /** The alignment rows for `passages`. */
  const alignmentsOn = async (passages: string[]) => {
    const { data, error } = await db
      .from('folio_annotations_passage_alignments')
      .select('uuid, passage_uuid')
      .in('passage_uuid', passages);
    check(error, 'read alignments by passage');
    return data ?? [];
  };

  /**
   * Of the alignment rows among `uuids` that exist, those that name a passage
   * that is missing. Scoped to the given rows, so other data cannot break it.
   */
  const orphansAmong = async (uuids: string[]) => {
    const rows = await alignmentRows(uuids);
    const named = rows
      .map((r) => r.passage_uuid as string | null)
      .filter((p): p is string => !!p);
    if (!named.length) return [];
    const { data, error } = await db
      .from('passages')
      .select('uuid')
      .in('uuid', named);
    check(error, 'read passages');
    const present = new Set((data ?? []).map((p) => p.uuid as string));
    return rows.filter(
      (r) => r.passage_uuid && !present.has(r.passage_uuid as string),
    );
  };

  /** A passage as the editor loads it, with its content changed. */
  const edited = async (uuid: string, content: string): Promise<Passage> => {
    const loaded = await getPassage({ client: editor, uuid });
    expect(loaded).toBeTruthy();
    return { ...(loaded as Passage), content };
  };

  it('refuses a delete that folio annotations block, says why, and writes nothing', async () => {
    const blocked = await s.passage(work);
    const plain = await s.passage(work);
    const bystander = await s.passage(work);
    const folio = await rig.folioAnnotation(blocked, work);
    const before = await contentOf(bystander);

    const result = await savePassagesWithDeletions({
      client: editor,
      passages: [await edited(bystander, 'changed in the same save')],
      deletedUuids: [blocked, plain],
    });

    expect(result.success).toBe(false);
    expect(result.error).toMatch(/folio annotation/i);
    expect(await exists(blocked)).toBe(true);
    expect(await exists(plain)).toBe(true);
    expect(await contentOf(bystander)).toBe(before);

    // With the block gone, the same save goes through.
    await rig.removeFolioAnnotation(folio);
    const retry = await savePassagesWithDeletions({
      client: editor,
      passages: [await edited(bystander, 'changed in the same save')],
      deletedUuids: [blocked, plain],
    });
    expect(retry.success).toBe(true);
    expect(await exists(blocked)).toBe(false);
    expect(await exists(plain)).toBe(false);
    expect(await contentOf(bystander)).toBe('changed in the same save');
  });

  it('reports the references it found, and leaves other works dirty and their links in place', async () => {
    const otherA = await s.work();
    const otherB = await s.work();
    const target = await s.passage(work);
    const citer = await s.passage(work);
    const holderA = await s.passage(otherA);
    const holderB = await s.passage(otherB);

    const endNote = await rig.link('end-note-link', citer, target);
    const mention = await rig.link('mention', holderA, target);
    const internal = await rig.link('internal-link', holderB, target);
    const alignment = await rig.alignment(target, toh);
    const thread = await rig.thread(target);

    const dirtyA = await draftTouchedAt(otherA);
    const dirtyB = await draftTouchedAt(otherB);
    const alignmentBefore = await snapshotOf([alignment]);

    const result = await savePassagesWithDeletions({
      client: editor,
      passages: [],
      deletedUuids: [target],
    });

    expect(result.success).toBe(true);
    expect(await exists(target)).toBe(false);

    // The result carries the inventory read before the delete.
    const refs = result.references;
    expect(refs).toBeDefined();
    expect(refs?.links.map((l) => l.annotationUuid).sort()).toEqual(
      [endNote, mention, internal].sort(),
    );
    expect(
      refs?.links
        .filter((l) => l.otherWork)
        .map((l) => l.annotationUuid)
        .sort(),
    ).toEqual([mention, internal].sort());
    expect(refs?.alignments.map((a) => a.uuid)).toEqual([alignment]);
    expect(refs?.comments.map((c) => c.threadUuid)).toEqual([thread]);
    expect(refs?.folioAnnotations).toEqual([]);

    // Existing behaviour: the endnote link to a deleted endnote goes.
    expect(await annotationExists(endNote)).toEqual([]);
    // New: links held in other works stay for repair, and their works are dirty.
    expect(await annotationExists(mention)).toHaveLength(1);
    expect(await annotationExists(internal)).toHaveLength(1);
    expect(await draftTouchedAt(otherA)).toBeGreaterThan(dirtyA);
    expect(await draftTouchedAt(otherB)).toBeGreaterThan(dirtyB);
    // The alignment reported above is kept, detached from the passage.
    await expectDetached(alignmentBefore);
  });

  describe('alignments are detached from a deleted passage', () => {
    it('keeps the alignment of a passage deleted through the save, with its passage cleared, so none names a missing passage', async () => {
      const doomed = await s.passage(work);
      const kept = await s.passage(work);
      const bystander = await s.passage(work);
      // A passage can be aligned in more than one Toh.
      const first = await rig.alignment(doomed, toh, {
        start: '2a',
        end: '2b',
      });
      const second = await rig.alignment(doomed, toh, {
        start: '3a',
        end: '3b',
      });
      const keptAlignment = await rig.alignment(kept, toh);
      const before = await snapshotOf([first, second]);
      const keptBefore = await snapshotOf([keptAlignment]);

      const result = await savePassagesWithDeletions({
        client: editor,
        passages: [await edited(bystander, 'changed in the same save')],
        deletedUuids: [doomed],
      });

      expect(result.success).toBe(true);
      expect(await exists(doomed)).toBe(false);
      await expectDetached(before);
      expect(await alignmentsOn([doomed])).toEqual([]);
      // Only the deleted passage's alignments change.
      expect(await exists(kept)).toBe(true);
      expect(await snapshotOf([keptAlignment])).toEqual(keptBefore);
      expect(await orphansAmong([first, second, keptAlignment])).toEqual([]);
    });

    it('detaches the alignments of every passage in a deleted range', async () => {
      const one = await s.passage(work);
      const two = await s.passage(work);
      const three = await s.passage(work);
      const a1 = await rig.alignment(one, toh, { start: '5a', end: '5b' });
      const a2 = await rig.alignment(two, toh, { start: '6a', end: '6b' });
      const a3 = await rig.alignment(three, toh, { start: '7a', end: '7b' });
      const before = await snapshotOf([a1, a2, a3]);

      const result = await savePassagesWithDeletions({
        client: editor,
        passages: [],
        deletedUuids: [one, two, three],
      });

      expect(result.success).toBe(true);
      await expectDetached(before);
      expect(await alignmentsOn([one, two, three])).toEqual([]);
      expect(await orphansAmong([a1, a2, a3])).toEqual([]);
    });

    it('keeps the alignment when a blocked delete refuses', async () => {
      const blocked = await s.passage(work);
      const alignment = await rig.alignment(blocked, toh);
      const folio = await rig.folioAnnotation(blocked, work);

      const result = await savePassagesWithDeletions({
        client: editor,
        passages: [],
        deletedUuids: [blocked],
      });

      expect(result.success).toBe(false);
      expect(await exists(blocked)).toBe(true);
      expect(
        (await alignmentRows([alignment])).map((r) => r.passage_uuid),
      ).toEqual([blocked]);

      await rig.removeFolioAnnotation(folio);
    });

    it('is enforced by the database: deleting a passage clears its alignment, which stays', async () => {
      const doomed = await s.passage(work);
      const alignment = await rig.alignment(doomed, toh);
      const before = await snapshotOf([alignment]);

      const { error } = await db.from('passages').delete().eq('uuid', doomed);
      check(error, 'delete passage');

      expect(await exists(doomed)).toBe(false);
      await expectDetached(before);
      expect(await orphansAmong([alignment])).toEqual([]);
    });

    it('is enforced by the database: an alignment cannot name a passage that does not exist', async () => {
      const uuid = uid();
      try {
        const { error } = await db
          .from('folio_annotations_passage_alignments')
          .insert({
            uuid,
            passage_uuid: uid(),
            toh,
            start_folio: '1a',
            end_folio: '1b',
          });
        // 23503: foreign_key_violation.
        expect(error?.code).toBe('23503');
      } finally {
        await db
          .from('folio_annotations_passage_alignments')
          .delete()
          .eq('uuid', uuid);
      }
    });
  });

  describe('other works that point at a deleted passage', () => {
    const touchedBy = async (kind: 'mention' | 'internal-link') => {
      const other = await s.work();
      const target = await s.passage(work);
      const holder = await s.passage(other);
      const link = await rig.link(kind, holder, target);
      const before = await draftTouchedAt(other);

      const result = await savePassagesWithDeletions({
        client: editor,
        passages: [],
        deletedUuids: [target],
      });
      expect(result.success).toBe(true);
      expect(await exists(target)).toBe(false);

      // The link stays, naming the passage it always named.
      const left = await annotationExists(link);
      expect(left).toHaveLength(1);
      expect(JSON.stringify(left[0].content)).toContain(target);
      expect(await draftTouchedAt(other)).toBeGreaterThan(before);
    };

    it('marks a work that mentions the passage out of date and keeps the mention', async () => {
      await touchedBy('mention');
    });

    it('marks a work that internal-links to the passage out of date and keeps the link', async () => {
      await touchedBy('internal-link');
    });

    it('marks every such work out of date when a range is deleted in one save', async () => {
      const otherA = await s.work();
      const otherB = await s.work();
      const first = await s.passage(work);
      const second = await s.passage(work);
      const holderA = await s.passage(otherA);
      const holderB = await s.passage(otherB);
      const linkA = await rig.link('mention', holderA, first);
      const linkB = await rig.link('internal-link', holderB, second);
      const beforeA = await draftTouchedAt(otherA);
      const beforeB = await draftTouchedAt(otherB);

      const result = await savePassagesWithDeletions({
        client: editor,
        passages: [],
        deletedUuids: [first, second],
      });

      expect(result.success).toBe(true);
      expect(await draftTouchedAt(otherA)).toBeGreaterThan(beforeA);
      expect(await draftTouchedAt(otherB)).toBeGreaterThan(beforeB);
      expect(await annotationExists(linkA)).toHaveLength(1);
      expect(await annotationExists(linkB)).toHaveLength(1);
    });

    it('marks the work out of date when the passage is deleted in the database, not only through the save', async () => {
      const other = await s.work();
      const target = await s.passage(work);
      const holder = await s.passage(other);
      const link = await rig.link('mention', holder, target);
      const before = await draftTouchedAt(other);

      const { error } = await db.from('passages').delete().eq('uuid', target);
      check(error, 'delete passage');

      expect(await draftTouchedAt(other)).toBeGreaterThan(before);
      expect(await annotationExists(link)).toHaveLength(1);
    });
  });

  it('reports no references for a passage nothing points at', async () => {
    const lone = await s.passage(work);

    const result = await savePassagesWithDeletions({
      client: editor,
      passages: [],
      deletedUuids: [lone],
    });

    expect(result.success).toBe(true);
    expect(result.references).toBeDefined();
    expect(result.references?.links).toEqual([]);
    expect(result.references?.alignments).toEqual([]);
    expect(result.references?.folioAnnotations).toEqual([]);
    expect(result.references?.comments).toEqual([]);
    expect(result.references?.commentMentions).toEqual([]);
  });
});
