import { Schema } from '@tiptap/pm/model';
import { WorkDocument } from '@eightyfourthousand/lib-doc-model';

import { RowFeed, type RowMeta, type RowMetaPage } from './spine-feed';
import { StackHydration } from './stack-hydration';

jest.mock('@eightyfourthousand/client-graphql', () => ({}));

const schema = new Schema({
  nodes: {
    doc: { content: 'block+' },
    paragraph: { group: 'block', content: 'inline*', toDOM: () => ['p', 0] },
    text: { group: 'inline' },
  },
});

/** 1.1–1.250 with 1.120 missing, then 2.1–2.300. */
const ROWS: RowMeta[] = [
  ...Array.from({ length: 249 }, (_, i) => `1.${i < 119 ? i + 1 : i + 2}`),
  ...Array.from({ length: 300 }, (_, i) => `2.${i + 1}`),
].map((label, i) => ({ uuid: `p${i}`, label, type: 'translation', sort: i }));

const setup = async ({ failAfter = Infinity } = {}) => {
  let hold: Promise<void> | null = null;
  const work = new WorkDocument({ workUuid: 'w1', schema });
  let calls = 0;
  const page = (from: number, to: number): RowMetaPage => ({
    metas: ROWS.slice(Math.max(0, from), to),
    prevCursor: from > 0 ? ROWS[from].uuid : undefined,
    nextCursor: to < ROWS.length ? ROWS[to - 1].uuid : undefined,
    hasMoreBefore: from > 0,
    hasMoreAfter: to < ROWS.length,
  });
  const feed = new RowFeed(
    work,
    {
      metas: async ({ cursor, limit, direction }) => {
        calls += 1;
        if (calls > failAfter) {
          return { metas: [], hasMoreAfter: false, hasMoreBefore: false };
        }
        const at = ROWS.findIndex((row) => row.uuid === cursor);
        if (direction === 'AROUND') return page(at, at + 50);
        if (direction === 'BACKWARD') return page(Math.max(0, at - limit), at);
        if (hold) await hold;
        return page(at + 1, at + 1 + limit);
      },
      content: async () => null,
    },
    'translation',
  );
  const hydration = new StackHydration({
    work,
    spineFeed: feed,
    tab: 'translation',
    windowKey: 'translation',
    bump: () => undefined,
  } as unknown as ConstructorParameters<typeof StackHydration>[0]);
  /** Pages asked for after this arrive once the returned function is called. */
  const holdPages = () => {
    let release: () => void = () => undefined;
    hold = new Promise((resolve) => (release = resolve));
    return release;
  };
  return { work, feed, hydration, holdPages };
};

describe('loadSeries', () => {
  // The window opens on the passage after the gap, with nothing before it.
  it('loads what comes before a passage and the rest of its series', async () => {
    const { work, feed, hydration } = await setup();
    await feed.reveal('p119');
    expect(await hydration.loadSeries('p119')).toBe(true);
    expect(feed.hasMore).toBe(true);

    work.renumberFrom('p119');
    expect(work.spine.meta('p119')?.label).toBe('1.120');
    expect(work.spine.meta('p248')?.label).toBe('1.249');
    expect(work.spine.meta('p249')?.label).toBe('2.1');
    expect(work.spine.labelsToStore()).toHaveLength(130);
  });

  // The rename put back moves where the series starts.
  it('looks before the passage again when it changes while loading', async () => {
    const { work, feed, hydration, holdPages } = await setup();
    await feed.reveal('p119');
    work.setLabel('p119', '1.x');
    work.setLabel('p120', '1.121');
    work.setLabel('p119', '1.119');
    const arrive = holdPages();
    const loading = hydration.loadSeries('p120');
    work.undo();
    arrive();
    expect(await loading).toBe(true);
    expect(work.spine.indexOf('p118')).toBeGreaterThanOrEqual(0);
  });

  it('keeps a renumbered run when a link leads outside it', async () => {
    const { work, feed, hydration } = await setup();
    await feed.reveal('p119');
    await hydration.loadSeries('p119');
    work.renumberFrom('p119');
    await feed.reveal('p500');
    expect(work.spine.meta('p119')?.label).toBe('1.120');
    expect(work.spine.labelsToStore()).toHaveLength(130);
  });

  // Added to the new run, it would end the series early.
  it('drops a page asked for by a run since replaced', async () => {
    const { work, feed, holdPages } = await setup();
    await feed.reveal('p0');
    const arrive = holdPages();
    const late = feed.extend();
    await feed.reveal('p300');
    arrive();
    await late;
    expect(work.spine.indexOf('p300')).toBe(0);
    expect(work.spine.entries().at(-1)?.uuid).toBe('p349');
  });

  it('says when part of the series could not be read', async () => {
    const { feed, hydration } = await setup({ failAfter: 2 });
    await feed.reveal('p119');
    expect(await hydration.loadSeries('p119')).toBe(false);
  });
});
