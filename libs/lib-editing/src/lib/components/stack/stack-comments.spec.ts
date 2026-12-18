import { PassageLoader } from '@eightyfourthousand/lib-doc-model';
import { removeWorksCommentAnchors } from './stack-comments';
import { createStackWorkDocument } from './stack-work';

// See PassageStackController.spec.ts — building the stack schema reaches
// `data-access/ssr` through two client barrels that leak it.
jest.mock('next/server', () => ({
  NextRequest: class {},
  NextResponse: class {},
}));
jest.mock('resend', () => ({ Resend: class {} }));

const commented = (uuid: string, comment: string) => ({
  type: 'paragraph',
  attrs: { uuid },
  content: [
    { type: 'text', text: 'a ' },
    {
      type: 'text',
      text: 'noted',
      marks: [{ type: 'comment', attrs: { uuid: `anchor-${uuid}`, comment } }],
    },
    { type: 'text', text: ' word' },
  ],
});

const commentsIn = (
  work: ReturnType<typeof createStackWorkDocument>,
  uuid: string,
) => {
  const found: string[] = [];
  work.store
    .ensure(uuid)
    .toNode()
    .descendants((node) => {
      node.marks.forEach((mark) => found.push(mark.attrs.comment));
      return true;
    });
  return found;
};

describe('removeWorksCommentAnchors', () => {
  it("takes a thread's anchors off every held passage, and only that thread's", async () => {
    const work = createStackWorkDocument({ workUuid: 'w1' });
    work.seedSpine([
      { uuid: 'p1', label: '1', type: 'translation' },
      { uuid: 'p2', label: '2', type: 'translation' },
    ]);
    work.store.create('p1', [commented('a', 't1')]);
    work.store.create('p2', [commented('b', 't2')]);

    await removeWorksCommentAnchors('t1', [work], []);

    expect(commentsIn(work, 'p1')).toEqual([]);
    expect(work.store.ensure('p1').text).toBe('a noted word');
    expect(work.store.ensure('p1').isDirty).toBe(true);
    expect(commentsIn(work, 'p2')).toEqual(['t2']);
    expect(work.store.ensure('p2').isDirty).toBe(false);
  });

  it('loads a passage it is told about before taking the anchors off', async () => {
    const loadPassages = jest.fn(async (_work: string, uuids: string[]) =>
      uuids.map((uuid) => ({ uuid, content: [commented(`n-${uuid}`, 't1')] })),
    );
    const work = createStackWorkDocument({
      workUuid: 'w1',
      loader: new PassageLoader({
        sources: [{ name: 'test', loadPassages }],
      }),
    });
    work.seedSpine([{ uuid: 'far', label: '9', type: 'translation' }]);
    expect(work.store.has('far')).toBe(false);

    await removeWorksCommentAnchors('t1', [work], [[work, ['far']]]);

    expect(loadPassages).toHaveBeenCalledWith('w1', ['far']);
    expect(commentsIn(work, 'far')).toEqual([]);
    expect(work.store.ensure('far').isDirty).toBe(true);
  });

  it('changes nothing when a passage it is told about cannot be loaded', async () => {
    const work = createStackWorkDocument({
      workUuid: 'w1',
      loader: new PassageLoader({
        sources: [{ name: 'test', loadPassages: async () => [] }],
      }),
    });
    work.seedSpine([{ uuid: 'p1', label: '1', type: 'translation' }]);
    work.store.create('p1', [commented('a', 't1')]);

    expect(
      await removeWorksCommentAnchors('t1', [work], [[work, ['gone']]]),
    ).toEqual(['gone']);
    expect(commentsIn(work, 'p1')).toEqual(['t1']);
  });

  /** A work that loads each row it is asked for with a mark for `t1`. */
  const loading = (workUuid: string) => {
    const loadPassages = jest.fn(async (_work: string, uuids: string[]) =>
      uuids.map((uuid) => ({ uuid, content: [commented(`n-${uuid}`, 't1')] })),
    );
    const work = createStackWorkDocument({
      workUuid,
      loader: new PassageLoader({ sources: [{ name: 'test', loadPassages }] }),
    });
    return { work, loadPassages };
  };

  it('loads the glossary entries it is told about, in their own work', async () => {
    const passages = loading('w1');
    const glossary = loading('w1-glossary');
    passages.work.seedSpine([{ uuid: 'p1', label: '1', type: 'translation' }]);
    glossary.work.seedSpine([{ uuid: 'g9', label: 'Indra', type: 'glossary' }]);

    expect(
      await removeWorksCommentAnchors(
        't1',
        [passages.work, glossary.work],
        [
          [passages.work, ['p1']],
          [glossary.work, ['g9']],
        ],
      ),
    ).toEqual([]);

    expect(glossary.loadPassages).toHaveBeenCalledWith('w1-glossary', ['g9']);
    expect(passages.loadPassages).toHaveBeenCalledWith('w1', ['p1']);
    expect(commentsIn(glossary.work, 'g9')).toEqual([]);
    expect(glossary.work.store.ensure('g9').isDirty).toBe(true);
    expect(commentsIn(passages.work, 'p1')).toEqual([]);
  });

  it('changes no passage when a glossary entry it names is out of reach', async () => {
    const passages = loading('w1');
    const glossary = loading('w1-glossary');
    passages.work.seedSpine([{ uuid: 'p1', label: '1', type: 'translation' }]);
    passages.work.store.create('p1', [commented('a', 't1')]);
    // Read, but on no page the glossary has loaded, so no save would reach it.
    glossary.work.seedSpine([{ uuid: 'g1', label: 'Indra', type: 'glossary' }]);

    expect(
      await removeWorksCommentAnchors(
        't1',
        [passages.work, glossary.work],
        [
          [passages.work, []],
          [glossary.work, ['g9']],
        ],
      ),
    ).toEqual(['g9']);
    expect(commentsIn(passages.work, 'p1')).toEqual(['t1']);
  });

  it('reports the entries it names as out of reach when there is no glossary', async () => {
    const passages = loading('w1');
    passages.work.seedSpine([{ uuid: 'p1', label: '1', type: 'translation' }]);
    passages.work.store.create('p1', [commented('a', 't1')]);

    expect(
      await removeWorksCommentAnchors(
        't1',
        [passages.work],
        [
          [passages.work, []],
          [undefined, ['g9']],
        ],
      ),
    ).toEqual(['g9']);
    expect(commentsIn(passages.work, 'p1')).toEqual(['t1']);
  });

  it('removes marks cleanly without dirtying held passages in adjustment mode', async () => {
    const work = createStackWorkDocument({ workUuid: 'w1' });
    work.seedSpine([{ uuid: 'p1', label: '1', type: 'translation' }]);
    work.store.create('p1', [commented('a', 't1')]);
    const doc = work.store.ensure('p1');
    doc.markSynced();
    expect(doc.loadedCommentAnnotations()).toEqual(['anchor-a']);

    expect(
      await removeWorksCommentAnchors('t1', [work], [], 'adjustment'),
    ).toEqual([]);

    expect(commentsIn(work, 'p1')).toEqual([]);
    expect(doc.isDirty).toBe(false);
    expect(doc.loadedCommentAnnotations()).toEqual([]);
  });
});
