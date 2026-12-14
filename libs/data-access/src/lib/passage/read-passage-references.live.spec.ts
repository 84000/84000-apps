/**
 * @jest-environment node
 */
// What points at a passage that is about to be deleted, read through the
// public `readPassageReferences` against a local Supabase. Live (see
// live.fixture.ts): creates its own works and removes them in afterAll.
import {
  Scratch,
  describeLive,
  serviceClient,
  signedInClient,
} from '../../live.fixture';
import type { DataClient } from '../types';
import { readPassageReferences, type PassageReferences } from '../../index';
import { ReferenceRig } from './passage-references.fixture';

describeLive('the references to passages that are about to be deleted', () => {
  let editor: DataClient;
  let s: Scratch;
  let rig: ReferenceRig;

  let workA: string;
  let workB: string;
  let toh: string;
  // Passages in work A: a1 and a2 are read; a4 is pointed at by decoys; a5 by nothing.
  let a1: string;
  let a2: string;
  let a3: string;
  let a4: string;
  let a5: string;
  let b1: string;
  // Rows that point at a1 or a2.
  let endNote: string;
  let mentionFromB: string;
  let internalFromB: string;
  let linkFromA2: string;
  let commentMention: string;
  let alignment: string;
  let folio: string;
  let thread: string;

  beforeAll(async () => {
    const db = serviceClient();
    editor = signedInClient('editor');
    s = new Scratch(db);
    rig = new ReferenceRig(s);

    const aWork = await rig.workWithToh();
    workA = aWork.work;
    toh = aWork.number;
    workB = await s.work();
    a1 = await s.passage(workA);
    a2 = await s.passage(workA);
    a3 = await s.passage(workA);
    a4 = await s.passage(workA);
    a5 = await s.passage(workA);
    b1 = await s.passage(workB);

    endNote = await rig.link('end-note-link', a3, a1);
    mentionFromB = await rig.link('mention', b1, a1);
    internalFromB = await rig.link('internal-link', b1, a2);
    linkFromA2 = await rig.link('mention', a2, a1);
    // Not a link kind: a glossary annotation that happens to carry the uuid.
    await s.annotation(a3, a1);
    // Decoys on a4: they point at it, not at a1 or a2.
    await rig.link('mention', a3, a4);

    commentMention = await rig.commentMention(a3, a1);
    alignment = await rig.alignment(a1, toh, { start: '4a', end: '4b' });
    await rig.alignment(a4, toh);
    folio = await rig.folioAnnotation(a1, workA);
    thread = await rig.thread(a1);
  });

  afterAll(async () => {
    await rig?.cleanup();
    await s?.cleanup();
  });

  const read = async (
    ...passageUuids: string[]
  ): Promise<PassageReferences> => {
    const result = await readPassageReferences({
      client: editor,
      passageUuids,
    });
    if ('error' in result) throw new Error(result.error);
    return result.data;
  };

  const sorted = (values: string[]) => [...values].sort();

  it('lists everything that points at one passage, with where each lives', async () => {
    const refs = await read(a1);

    expect(sorted(refs.links.map((l) => l.annotationUuid))).toEqual(
      sorted([endNote, mentionFromB, linkFromA2]),
    );
    const byUuid = Object.fromEntries(
      refs.links.map((l) => [l.annotationUuid, l]),
    );
    expect(byUuid[endNote]).toMatchObject({
      kind: 'end-note-link',
      target: a1,
      passageUuid: a3,
      workUuid: workA,
      otherWork: false,
      passageLabel: await rig.labelOf(a3),
    });
    expect(byUuid[mentionFromB]).toMatchObject({
      kind: 'mention',
      target: a1,
      passageUuid: b1,
      workUuid: workB,
      otherWork: true,
      passageLabel: await rig.labelOf(b1),
    });

    expect(refs.commentMentions).toEqual([
      { commentUuid: commentMention, target: a1 },
    ]);
    expect(refs.alignments).toHaveLength(1);
    expect(refs.alignments[0]).toMatchObject({
      uuid: alignment,
      target: a1,
      startFolio: '4a',
      endFolio: '4b',
    });
    expect(refs.folioAnnotations).toEqual([{ uuid: folio, target: a1 }]);
    expect(refs.comments).toEqual([{ threadUuid: thread, target: a1 }]);
  });

  it('reads a range: adds the other passages, and skips links between the range itself', async () => {
    const refs = await read(a1, a2);

    // The mention held by a2 points at a1, but both are being deleted.
    expect(refs.links.map((l) => l.annotationUuid)).not.toContain(linkFromA2);
    expect(sorted(refs.links.map((l) => l.annotationUuid))).toEqual(
      sorted([endNote, mentionFromB, internalFromB]),
    );
    expect(
      refs.links.find((l) => l.annotationUuid === internalFromB),
    ).toMatchObject({
      kind: 'internal-link',
      target: a2,
      passageUuid: b1,
      otherWork: true,
    });
  });

  it('lists nothing for a passage nothing points at', async () => {
    const refs = await read(a5);

    expect(refs.links).toEqual([]);
    expect(refs.commentMentions).toEqual([]);
    expect(refs.folioAnnotations).toEqual([]);
    expect(refs.comments).toEqual([]);
    expect(refs.alignments).toEqual([]);
  });
});
