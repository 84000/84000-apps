import { PassageLoader } from '@eightyfourthousand/lib-doc-model';
import { removeStackCommentAnchors } from './stack-comments';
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

describe('removeStackCommentAnchors', () => {
  it("takes a thread's anchors off every held passage, and only that thread's", async () => {
    const work = createStackWorkDocument({ workUuid: 'w1' });
    work.seedSpine([
      { uuid: 'p1', label: '1', type: 'translation' },
      { uuid: 'p2', label: '2', type: 'translation' },
    ]);
    work.store.create('p1', [commented('a', 't1')]);
    work.store.create('p2', [commented('b', 't2')]);

    await removeStackCommentAnchors(work, 't1');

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

    await removeStackCommentAnchors(work, 't1', ['far']);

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

    expect(await removeStackCommentAnchors(work, 't1', ['gone'])).toEqual([
      'gone',
    ]);
    expect(commentsIn(work, 'p1')).toEqual(['t1']);
  });
});
