/**
 * @jest-environment node
 */
// Matched instances applied with `applyWorkEdits`, one call per chunk, are
// written, and a second find proposes nothing for those spans.
//
// Skipped unless DATA_ACCESS_LIVE=1; see live.fixture.ts for the environment.
import {
  Scratch,
  check,
  describeLive,
  serviceClient,
  signedInClient,
  uid,
} from '../../../live.fixture';
import type { DataClient } from '../../types';
import { readGlossaryInstanceInputs } from '../../read/glossary-instances';
import { applyWorkEdits } from '../../work-edits/apply-work-edits';
import { buildInstanceEdits, chunkEdits } from './edits';
import {
  findGlossaryInstances,
  type GlossaryInstanceAnnotation,
  type GlossaryInstanceInput,
  type GlossaryInstanceTerm,
} from './find';

describeLive('glossary instances applied with applyWorkEdits', () => {
  let db: DataClient;
  let s: Scratch;
  let work: string;
  let terms: GlossaryInstanceTerm[];
  const passages = [
    'The nature of mind is clear.',
    'Mind and nature, and the nature of mind again.',
    'Nothing to link here.',
  ].map((content, i) => ({
    uuid: uid(),
    anchor: `p-${i}`,
    label: `1.${i + 1}`,
    type: 'translation',
    content,
  }));

  beforeAll(async () => {
    db = serviceClient();
    s = new Scratch(db);
    work = await s.work();
    const { error } = await db.from('passages').insert(
      passages.map((p, i) => ({
        uuid: p.uuid,
        work_uuid: work,
        label: p.label,
        sort: i + 1,
        type: p.type,
        content: p.content,
      })),
    );
    check(error, 'insert passages');
    terms = [];
    for (const english of ['nature', 'mind']) {
      const authorityUuid = await s.authority();
      const nameUuid = await s.name({
        authorityUuid,
        language: 'en',
        content: english,
      });
      const uuid = await s.row({ workUuid: work, authorityUuid, nameUuid });
      terms.push({ uuid, anchor: `g-${english}`, english });
    }
  });

  afterAll(async () => {
    await s?.cleanup();
    if (s) {
      const left = Object.values(await s.leftovers());
      expect(left.every((n) => n === 0)).toBe(true);
    }
  });

  /** The work's glossary instances, as matching reads them. */
  const instances = async (): Promise<GlossaryInstanceAnnotation[]> => {
    const { data, error } = await db
      .from('passage_annotations')
      .select('passage_uuid, type, start, end, content')
      .in(
        'passage_uuid',
        passages.map((p) => p.uuid),
      )
      .eq('type', 'glossary-instance');
    check(error, 'read instances');
    return (data ?? []).map((a) => ({
      passage: a.passage_uuid,
      type: a.type,
      start: a.start,
      end: a.end,
      glossary: (a.content as { uuid?: string }[]).find((c) => c.uuid)?.uuid,
    }));
  };

  const find = async () => {
    const input: GlossaryInstanceInput = {
      terms,
      passages,
      annotations: await instances(),
    };
    return findGlossaryInstances(input, { many: 150 }).candidates;
  };

  it('adds every chunk, and a second find proposes none of them', async () => {
    const candidates = await find();
    expect(candidates).toHaveLength(6);

    const { edits, unknown } = buildInstanceEdits(candidates, terms);
    expect(unknown).toEqual([]);
    const batches = chunkEdits(edits, 2);
    expect(batches.length).toBeGreaterThan(1);

    const editor = signedInClient('editor');
    for (const ops of batches) {
      const res = await applyWorkEdits({ client: editor, workUuid: work, ops });
      expect(res).toMatchObject({ success: true });
    }

    const written = await instances();
    expect(written).toHaveLength(6);
    expect(
      written
        .map((a) => `${a.passage}:${a.start}-${a.end} ${a.glossary}`)
        .sort(),
    ).toEqual(
      candidates
        .map((c) => {
          const t = terms.find((x) => x.anchor === c.term);
          return `${c.passage}:${c.start}-${c.end} ${t?.uuid}`;
        })
        .sort(),
    );
    expect(await find()).toEqual([]);

    // Read back as a caller would, the instances still count.
    const read = await readGlossaryInstanceInputs(editor, work);
    expect(read?.annotations).toHaveLength(6);
    expect(
      findGlossaryInstances(read as GlossaryInstanceInput, { many: 150 })
        .candidates,
    ).toEqual([]);
  });
});
