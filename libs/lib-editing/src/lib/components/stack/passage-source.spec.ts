import type { GraphQLClient } from '@eightyfourthousand/client-graphql';
import { Spine, type PassageSnapshot } from '@eightyfourthousand/lib-doc-model';

import type { PassageReference } from '../editor/extensions/Passage/PassageNode.ssr';
import { graphqlPassageSource } from './passage-source';
import type { PassageExtras } from './types';

jest.mock('@eightyfourthousand/client-graphql', () => ({
  getPassageMetaPage: jest.fn(),
  getTranslationBlocks: jest.fn(),
  getTranslationBlocksAround: jest.fn(),
}));

// eslint-disable-next-line @typescript-eslint/no-var-requires
const clientGraphql = jest.requireMock(
  '@eightyfourthousand/client-graphql',
) as {
  getPassageMetaPage: jest.Mock;
  getTranslationBlocks: jest.Mock;
  getTranslationBlocksAround: jest.Mock;
};

const client = {} as GraphQLClient;

const seeds = (count: number) =>
  Array.from({ length: count }, (_, i) => ({
    uuid: `p${i}`,
    label: `${i + 1}`,
    type: 'translation' as const,
  }));

const spineOf = (count: number) => {
  const spine = new Spine('w1');
  spine.seed(seeds(count));
  return spine;
};

/**
 * One page as `getTranslationBlocks` returns it: passage nodes carrying
 * identity in `attrs` and the passage's children in `content`.
 */
const page = (uuids: string[], hasMoreAfter = false) => ({
  blocks: uuids.map((uuid) => ({
    type: 'passage',
    attrs: { uuid },
    content: [{ type: 'paragraph' }],
  })),
  nextCursor: hasMoreAfter ? uuids[uuids.length - 1] : undefined,
  hasMoreAfter,
  hasMoreBefore: false,
});

beforeEach(() => {
  clientGraphql.getPassageMetaPage.mockReset();
  clientGraphql.getTranslationBlocks.mockReset();
  clientGraphql.getTranslationBlocksAround.mockReset();
});

describe('graphqlPassageSource loadSpineMetas', () => {
  it('returns the first page as spine seeds, in server order, keeping sort', async () => {
    clientGraphql.getPassageMetaPage.mockResolvedValue({
      metas: [
        { uuid: 'p0', label: '1', sort: 4, type: 'translation', toh: 'toh145' },
        { uuid: 'p1', label: '2', sort: 90, type: 'endnotes', toh: undefined },
      ],
      hasMoreAfter: false,
    });
    const source = graphqlPassageSource({ client, workUuid: 'w1' });

    expect(await source.loadSpineMetas?.('w1')).toEqual([
      { uuid: 'p0', label: '1', type: 'translation', toh: 'toh145', sort: 4 },
      { uuid: 'p1', label: '2', type: 'endnotes', toh: undefined, sort: 90 },
    ]);
  });

  it('refuses a work it is not wired to', async () => {
    const source = graphqlPassageSource({ client, workUuid: 'w1' });
    expect(await source.loadSpineMetas?.('other')).toEqual([]);
    expect(clientGraphql.getPassageMetaPage).not.toHaveBeenCalled();
  });
});

describe('graphqlPassageSource loadPassages', () => {
  it('reads the run forward from the passage before it', async () => {
    const spine = spineOf(20);
    clientGraphql.getTranslationBlocks.mockResolvedValue(
      page(['p5', 'p6', 'p7']),
    );
    const source = graphqlPassageSource({
      client,
      workUuid: 'w1',
      spine: () => spine,
    });

    await source.loadPassages('w1', ['p5', 'p6', 'p7']);

    // `p4` is the run's predecessor in the spine and in the work, so the
    // cursor is exclusive and the read starts exactly at `p5`.
    expect(clientGraphql.getTranslationBlocks).toHaveBeenCalledWith(
      expect.objectContaining({ cursor: 'p4', maxPassages: 3 }),
    );
    // `AROUND` would have had to ask for twice the run and discard the half
    // before the cursor.
    expect(clientGraphql.getTranslationBlocksAround).not.toHaveBeenCalled();
  });

  it('asks for no more passages than the run holds', async () => {
    const spine = spineOf(20);
    clientGraphql.getTranslationBlocks.mockResolvedValue(
      page(['p5', 'p6', 'p7']),
    );
    const source = graphqlPassageSource({
      client,
      workUuid: 'w1',
      spine: () => spine,
    });

    await source.loadPassages('w1', ['p5', 'p6', 'p7']);

    const { maxPassages } = clientGraphql.getTranslationBlocks.mock.calls[0][0];
    expect(maxPassages).toBe(3);
  });

  it('falls back to AROUND for a run with no predecessor held', async () => {
    const spine = spineOf(20);
    clientGraphql.getTranslationBlocksAround.mockResolvedValue(
      page(['p0', 'p1']),
    );
    const source = graphqlPassageSource({
      client,
      workUuid: 'w1',
      spine: () => spine,
    });

    // `p0` opens the spine, so nothing before it is held to read forward from.
    await source.loadPassages('w1', ['p0', 'p1']);

    expect(clientGraphql.getTranslationBlocksAround).toHaveBeenCalledWith(
      expect.objectContaining({ passageUuid: 'p0' }),
    );
  });

  // The regression the sandbox caught: the entry before a run in the spine is
  // not the passage before it in the work. A spine holds a run per section
  // with the rest of the work missing between them, so reading forward from
  // the previous entry returns a different section's passages entirely.
  it('does not start from the spine entry before the run', async () => {
    const spine = new Spine('w1');
    spine.seed([
      { uuid: 'body0', label: '1', type: 'translation' },
      { uuid: 'body1', label: '2', type: 'translation' },
      { uuid: 'n0', label: 'n.1', type: 'endnotes' },
      { uuid: 'n1', label: 'n.2', type: 'endnotes' },
    ]);
    clientGraphql.getTranslationBlocksAround.mockResolvedValue(
      page(['n0', 'n1']),
    );
    const source = graphqlPassageSource({
      client,
      workUuid: 'w1',
      spine: () => spine,
    });

    const found = await source.loadPassages('w1', ['n0', 'n1']);

    expect(clientGraphql.getTranslationBlocksAround).toHaveBeenCalledWith(
      expect.objectContaining({ passageUuid: 'n0' }),
    );
    expect(clientGraphql.getTranslationBlocks).not.toHaveBeenCalled();
    expect(found.map((snapshot) => snapshot.uuid)).toEqual(['n0', 'n1']);
  });

  // A move not yet saved puts a passage where the server does not have it, so
  // its spine neighbour is no cursor for it, or for the passage after it.
  it('reads around a passage moved and not yet saved', async () => {
    const spine = new Spine('w1');
    spine.seed(
      ['a', 'b', 'c', 'd', 'e'].map((uuid, i) => ({
        uuid,
        label: `${i + 1}`,
        type: 'translation' as const,
        sort: 10 + i,
      })),
    );
    // `d` moved up, after `a`: the spine reads a, d, b, c, e.
    spine.move('d', 1, { renumber: false });
    // The server's order: around `b` is `b`, `c`.
    clientGraphql.getTranslationBlocksAround.mockImplementation(
      async ({ passageUuid }: { passageUuid: string }) =>
        page(passageUuid === 'b' ? ['b', 'c'] : [passageUuid]),
    );
    const source = graphqlPassageSource({
      client,
      workUuid: 'w1',
      spine: () => spine,
    });

    const found = await source.loadPassages('w1', ['d', 'b', 'c']);

    const around = clientGraphql.getTranslationBlocksAround.mock.calls.map(
      ([args]) => args.passageUuid,
    );
    expect(around.sort()).toEqual(['b', 'd']);
    // `c` still follows `b` on the server, so it is read with it.
    expect(clientGraphql.getTranslationBlocks).not.toHaveBeenCalled();
    expect(found.map((snapshot) => snapshot.uuid).sort()).toEqual([
      'b',
      'c',
      'd',
    ]);
  });

  // A work hydrates the union of its open windows, so one call carries both
  // tabs' passages. They meet in the spine with the rest of the work missing
  // between them, so reading them as one span starts in the body and never
  // reaches the endnotes — which is what left the endnotes tab in skeletons.
  it('reads each section separately when a window spans two of them', async () => {
    const spine = new Spine('w1');
    spine.seed([
      { uuid: 'body0', label: '1', type: 'translation' },
      { uuid: 'body1', label: '2', type: 'translation' },
      { uuid: 'n0', label: 'n.1', type: 'endnotes' },
      { uuid: 'n1', label: 'n.2', type: 'endnotes' },
    ]);
    clientGraphql.getTranslationBlocksAround
      .mockResolvedValueOnce(page(['body0', 'body1']))
      .mockResolvedValueOnce(page(['n0', 'n1']));
    const source = graphqlPassageSource({
      client,
      workUuid: 'w1',
      spine: () => spine,
    });

    const found = await source.loadPassages('w1', [
      'body1',
      'n0',
      'body0',
      'n1',
    ]);

    // Adjacent in the spine, but one read each.
    expect(clientGraphql.getTranslationBlocksAround).toHaveBeenCalledTimes(2);
    const cursors = clientGraphql.getTranslationBlocksAround.mock.calls.map(
      (call) => call[0].passageUuid,
    );
    expect(cursors).toEqual(['body0', 'n0']);
    expect(found.map((snapshot) => snapshot.uuid).sort()).toEqual([
      'body0',
      'body1',
      'n0',
      'n1',
    ]);
  });

  it('reads around the first row when nothing is loaded before it', async () => {
    const spine = spineOf(20);
    clientGraphql.getTranslationBlocksAround.mockResolvedValue(
      page(['p0', 'p1']),
    );
    const source = graphqlPassageSource({
      client,
      workUuid: 'w1',
      spine: () => spine,
    });

    const found = await source.loadPassages('w1', ['p0', 'p1']);

    expect(clientGraphql.getTranslationBlocksAround).toHaveBeenCalledWith(
      expect.objectContaining({ passageUuid: 'p0' }),
    );
    expect(clientGraphql.getTranslationBlocks).not.toHaveBeenCalled();
    expect(found.map((snapshot) => snapshot.uuid)).toEqual(['p0', 'p1']);
  });

  // The regression this guards: a spine that opened around a deep link starts
  // mid-work, so reading from the beginning returns a different part of the
  // text and every wanted passage is filtered out as unsupplied.
  it('does not read from the start of the work for a spine that opens mid-work', async () => {
    const spine = new Spine('w1');
    spine.seed([
      { uuid: 'p700', label: '701', type: 'translation' },
      { uuid: 'p701', label: '702', type: 'translation' },
    ]);
    clientGraphql.getTranslationBlocksAround.mockResolvedValue(
      page(['p700', 'p701']),
    );
    const source = graphqlPassageSource({
      client,
      workUuid: 'w1',
      spine: () => spine,
    });

    const found = await source.loadPassages('w1', ['p700', 'p701']);

    expect(clientGraphql.getTranslationBlocksAround).toHaveBeenCalledWith(
      expect.objectContaining({ passageUuid: 'p700' }),
    );
    expect(found).toHaveLength(2);
  });

  it('reads the whole run when the caller already holds part of the middle', async () => {
    const spine = spineOf(20);
    clientGraphql.getTranslationBlocks.mockResolvedValue(
      page(['p3', 'p4', 'p5', 'p6']),
    );
    const source = graphqlPassageSource({
      client,
      workUuid: 'w1',
      spine: () => spine,
    });

    // p4 and p5 are held, so only the ends are wanted — one contiguous read
    // still beats two requests for the exact set.
    const found = await source.loadPassages('w1', ['p3', 'p6']);

    expect(clientGraphql.getTranslationBlocks).toHaveBeenCalledWith(
      expect.objectContaining({ cursor: 'p2', maxPassages: 4 }),
    );
    // Passages pulled in by the span but not asked for are dropped: the loader
    // treats anything returned as answered.
    expect(found.map((s) => s.uuid)).toEqual(['p3', 'p6']);
  });

  // `AROUND` covers the head of the run; anything past it continues forward.
  it('pages when the run is longer than the server page limit', async () => {
    const spine = spineOf(250);
    const first = Array.from({ length: 100 }, (_, i) => `p${i}`);
    const second = Array.from({ length: 20 }, (_, i) => `p${100 + i}`);
    clientGraphql.getTranslationBlocksAround.mockResolvedValue(
      page(first, true),
    );
    clientGraphql.getTranslationBlocks.mockResolvedValueOnce(page(second));

    const source = graphqlPassageSource({
      client,
      workUuid: 'w1',
      spine: () => spine,
    });
    const found = await source.loadPassages('w1', [...first, ...second]);

    expect(clientGraphql.getTranslationBlocksAround).toHaveBeenCalledTimes(1);
    expect(clientGraphql.getTranslationBlocks).toHaveBeenCalledTimes(1);
    expect(
      clientGraphql.getTranslationBlocks.mock.calls[0][0].maxPassages,
    ).toBe(20);
    expect(found).toHaveLength(120);
  });

  it('stops rather than looping when a page comes back empty', async () => {
    const spine = spineOf(250);
    const head = Array.from({ length: 100 }, (_, i) => `p${i}`);
    // The head says there is more, and the continuation comes back empty.
    clientGraphql.getTranslationBlocksAround.mockResolvedValue(
      page(head, true),
    );
    clientGraphql.getTranslationBlocks.mockResolvedValue(page([]));
    const source = graphqlPassageSource({
      client,
      workUuid: 'w1',
      spine: () => spine,
    });

    const wanted = Array.from({ length: 120 }, (_, i) => `p${i}`);
    expect(await source.loadPassages('w1', wanted)).toHaveLength(100);
    expect(clientGraphql.getTranslationBlocks).toHaveBeenCalledTimes(1);
  });

  it('makes no request for an empty uuid list', async () => {
    const source = graphqlPassageSource({ client, workUuid: 'w1' });
    expect(await source.loadPassages('w1', [])).toEqual([]);
    expect(clientGraphql.getTranslationBlocks).not.toHaveBeenCalled();
  });

  it('refuses a work it is not wired to', async () => {
    const source = graphqlPassageSource({ client, workUuid: 'w1' });
    expect(await source.loadPassages('other', ['p0'])).toEqual([]);
    expect(clientGraphql.getTranslationBlocks).not.toHaveBeenCalled();
  });

  it('falls back to reading from the start when it has no spine', async () => {
    clientGraphql.getTranslationBlocks.mockResolvedValue(page(['p0', 'p1']));
    const source = graphqlPassageSource({ client, workUuid: 'w1' });

    const found = await source.loadPassages('w1', ['p1']);

    expect(clientGraphql.getTranslationBlocks).toHaveBeenCalledWith(
      expect.objectContaining({ cursor: undefined, maxPassages: 100 }),
    );
    expect(found.map((s) => s.uuid)).toEqual(['p1']);
  });
});

describe('graphqlPassageSource extras', () => {
  it("records each loaded passage's references and alignments beside the snapshots", async () => {
    const spine = spineOf(20);
    const references: PassageReference[] = [
      { uuid: 'p1', label: '2', type: 'translation', sort: 2 },
    ];
    const alignments = { toh1: { tibetan: 'བོད' } };
    const loaded = page(['p5', 'p6']);
    Object.assign(loaded.blocks[0].attrs, { references, alignments });
    clientGraphql.getTranslationBlocks.mockResolvedValue(loaded);
    const extras = new Map([['p6', { references }]]);
    const source = graphqlPassageSource({
      client,
      workUuid: 'w1',
      spine: () => spine,
      extras,
    });

    const snapshots = await source.loadPassages('w1', ['p5', 'p6']);

    expect(snapshots.map((snapshot) => Object.keys(snapshot))).toEqual([
      ['uuid', 'content'],
      ['uuid', 'content'],
    ]);
    expect(extras.get('p5')).toEqual({ references, alignments });
    // A passage whose references are gone no longer lists stale ones.
    expect(extras.get('p6')).toEqual({});
  });
});

describe('graphqlPassageSource prime', () => {
  /** A read that resolves when told to. */
  const held = <T>() => {
    let resolve: (value: T) => void = () => undefined;
    const promise = new Promise<T>((r) => (resolve = r));
    return { promise, resolve };
  };

  it('answers the primed passage from the read it started, without another', async () => {
    const around = held<ReturnType<typeof page>>();
    clientGraphql.getTranslationBlocksAround.mockReturnValueOnce(
      around.promise,
    );
    const spine = spineOf(10);
    const source = graphqlPassageSource({
      client,
      workUuid: 'w1',
      spine: () => spine,
    });

    source.prime('p5');
    const loading = source.loadPassages('w1', ['p5']);
    around.resolve(page(['p4', 'p5', 'p6']));

    expect((await loading).map((s) => s.uuid)).toEqual(['p5']);
    expect(clientGraphql.getTranslationBlocksAround).toHaveBeenCalledTimes(1);
    expect(clientGraphql.getTranslationBlocksAround).toHaveBeenCalledWith(
      expect.objectContaining({ passageUuid: 'p5', maxPassages: 3 }),
    );
    expect(clientGraphql.getTranslationBlocks).not.toHaveBeenCalled();
  });

  it('hands each primed passage out once', async () => {
    clientGraphql.getTranslationBlocksAround.mockResolvedValueOnce(
      page(['p4', 'p5', 'p6']),
    );
    clientGraphql.getTranslationBlocks.mockResolvedValue(page(['p5']));
    const spine = spineOf(10);
    const source = graphqlPassageSource({
      client,
      workUuid: 'w1',
      spine: () => spine,
    });

    source.prime('p5');
    await source.loadPassages('w1', ['p5']);
    const again = await source.loadPassages('w1', ['p5']);

    expect(again.map((s) => s.uuid)).toEqual(['p5']);
    expect(clientGraphql.getTranslationBlocks).toHaveBeenCalledWith(
      expect.objectContaining({ cursor: 'p4', maxPassages: 1 }),
    );
  });

  it('reads the rest of a load for itself', async () => {
    clientGraphql.getTranslationBlocksAround.mockResolvedValueOnce(
      page(['p4', 'p5', 'p6']),
    );
    clientGraphql.getTranslationBlocks.mockResolvedValue(page(['p7', 'p8']));
    const spine = spineOf(10);
    const source = graphqlPassageSource({
      client,
      workUuid: 'w1',
      spine: () => spine,
    });

    source.prime('p5');
    const loaded = await source.loadPassages('w1', ['p5', 'p6', 'p7', 'p8']);

    expect(loaded.map((s) => s.uuid).sort()).toEqual(['p5', 'p6', 'p7', 'p8']);
    expect(clientGraphql.getTranslationBlocks).toHaveBeenCalledWith(
      expect.objectContaining({ cursor: 'p6', maxPassages: 2 }),
    );
  });

  it('does not hold up a load for other passages while the prime is in flight', async () => {
    const around = held<ReturnType<typeof page>>();
    clientGraphql.getTranslationBlocksAround.mockReturnValueOnce(
      around.promise,
    );
    clientGraphql.getTranslationBlocks.mockResolvedValue(page(['p1']));
    const spine = spineOf(10);
    const source = graphqlPassageSource({
      client,
      workUuid: 'w1',
      spine: () => spine,
    });

    source.prime('p5');
    const loaded = await source.loadPassages('w1', ['p1']);

    expect(loaded.map((s) => s.uuid)).toEqual(['p1']);
    around.resolve(page(['p5']));
  });

  /** A page whose passages carry `version`, to tell two reads apart. */
  const versioned = (uuids: string[], version: string) => {
    const read = page(uuids);
    read.blocks.forEach((block) => {
      block.content = [{ type: 'paragraph', attrs: { version } }] as never;
      Object.assign(block.attrs, {
        references: [{ uuid: 'x', label: version, type: 'translation' }],
      });
    });
    return read;
  };
  const versionOf = (snapshot: PassageSnapshot) =>
    (snapshot.content as { attrs?: { version?: string } }[])[0]?.attrs?.version;

  it('never hands out a passage an ordinary read returned while the prime was out', async () => {
    const around = held<ReturnType<typeof page>>();
    clientGraphql.getTranslationBlocksAround.mockReturnValueOnce(
      around.promise,
    );
    clientGraphql.getTranslationBlocks.mockResolvedValue(
      versioned(['p8'], 'new'),
    );
    const spine = spineOf(12);
    const source = graphqlPassageSource({
      client,
      workUuid: 'w1',
      spine: () => spine,
    });

    source.prime('p9');
    await source.loadPassages('w1', ['p8']);
    around.resolve(versioned(['p8', 'p9', 'p10'], 'old'));
    await new Promise((resolve) => setTimeout(resolve, 0));
    const again = await source.loadPassages('w1', ['p8']);

    expect(again.map(versionOf)).toEqual(['new']);
    expect(clientGraphql.getTranslationBlocks).toHaveBeenCalledTimes(2);
  });

  it('hands nothing out from a prime a newer one replaced while it was out', async () => {
    const around = held<ReturnType<typeof page>>();
    clientGraphql.getTranslationBlocksAround
      .mockReturnValueOnce(around.promise)
      .mockResolvedValueOnce(versioned(['p19', 'p20', 'p21'], 'later'));
    clientGraphql.getTranslationBlocks.mockImplementation(
      async ({ cursor }: { cursor?: string }) =>
        versioned(cursor === 'p7' ? ['p8', 'p9'] : ['p8'], 'new'),
    );
    const extras = new Map<string, PassageExtras>();
    const spine = spineOf(30);
    const source = graphqlPassageSource({
      client,
      workUuid: 'w1',
      spine: () => spine,
      extras,
    });

    source.prime('p9');
    const waiting = source.loadPassages('w1', ['p8', 'p9']);
    source.prime('p20');
    await source.loadPassages('w1', ['p8']);
    around.resolve(versioned(['p8', 'p9', 'p10'], 'old'));

    expect((await waiting).map(versionOf)).toEqual(['new', 'new']);
    expect(extras.get('p8')?.references?.[0]?.label).toBe('new');
  });

  it('notes row data only for the primed passages it hands out', async () => {
    clientGraphql.getTranslationBlocksAround.mockResolvedValueOnce(
      versioned(['p4', 'p5', 'p6'], 'primed'),
    );
    const newer: PassageExtras = { references: [] };
    const extras = new Map<string, PassageExtras>([['p6', newer]]);
    const spine = spineOf(10);
    const source = graphqlPassageSource({
      client,
      workUuid: 'w1',
      spine: () => spine,
      extras,
    });

    source.prime('p5');
    await source.loadPassages('w1', ['p5']);

    expect(extras.get('p5')?.references?.[0]?.label).toBe('primed');
    expect(extras.get('p6')).toBe(newer);
    expect(extras.has('p4')).toBe(false);
  });

  it('drops the rest of the prime once its target is taken', async () => {
    clientGraphql.getTranslationBlocksAround.mockResolvedValueOnce(
      versioned(['p4', 'p5', 'p6'], 'primed'),
    );
    clientGraphql.getTranslationBlocks.mockResolvedValue(
      versioned(['p6'], 'read'),
    );
    const spine = spineOf(10);
    const source = graphqlPassageSource({
      client,
      workUuid: 'w1',
      spine: () => spine,
    });

    source.prime('p5');
    await source.loadPassages('w1', ['p5']);
    const later = await source.loadPassages('w1', ['p6']);

    expect(later.map(versionOf)).toEqual(['read']);
  });

  it('falls back to its own read when the prime fails', async () => {
    clientGraphql.getTranslationBlocksAround
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce(page(['p0', 'p1']));
    const spine = spineOf(10);
    const source = graphqlPassageSource({
      client,
      workUuid: 'w1',
      spine: () => spine,
    });

    source.prime('p0');
    const loaded = await source.loadPassages('w1', ['p0']);

    expect(loaded.map((s) => s.uuid)).toEqual(['p0']);
  });
});
