import { Schema } from '@tiptap/pm/model';
import { WorkDocument } from '@eightyfourthousand/lib-doc-model';

import { dirtyPassages, saveStackWork } from './stack-save';
import { placementsFor } from './stack-placement';

jest.mock('@eightyfourthousand/data-access', () => ({
  ...jest.requireActual('@eightyfourthousand/data-access'),
  createBrowserClient: jest.fn(() => ({})),
  savePassagesWithDeletions: jest.fn(),
  getPassageSorts: jest.fn(),
}));

const dataAccess = jest.requireMock('@eightyfourthousand/data-access') as {
  savePassagesWithDeletions: jest.Mock;
  getPassageSorts: jest.Mock;
};

const schema = new Schema({
  nodes: {
    doc: { content: 'block+' },
    paragraph: { group: 'block', content: 'inline*', toDOM: () => ['p', 0] },
    text: { group: 'inline' },
  },
});

const para = (text: string) => ({
  type: 'paragraph',
  content: [{ type: 'text', text }],
});

/** Saved passages a to e, sorts 10 to 14, and one endnote. */
const build = () => {
  const work = new WorkDocument({ workUuid: 'w1', schema });
  const rows = ['a', 'b', 'c', 'd', 'e'].map((uuid, i) => ({
    uuid,
    label: `${i + 1}`,
    type: 'translation',
    sort: 10 + i,
  }));
  work.seedSpine([
    ...rows,
    { uuid: 'n', label: 'n.1', type: 'endnotes', sort: 50 },
  ]);
  [...rows.map((row) => row.uuid), 'n'].forEach((uuid) => {
    work.store.create(uuid, [para(uuid)]);
    work.store.peek(uuid)?.markSynced();
  });
  return work;
};

const placements = (work: WorkDocument) =>
  placementsFor(work, dirtyPassages(work));

describe('placementsFor', () => {
  it('moves a passage dragged down, by the passage it follows', () => {
    const work = build();
    work.movePassages(['a'], { uuid: 'c', edge: 'after' });
    expect(placements(work)).toEqual({
      anchors: {},
      moves: { a: { after: 'c' } },
    });
  });

  it('moves a passage dragged to the top, by the passage after it', () => {
    const work = build();
    work.movePassages(['e'], { uuid: 'a', edge: 'before' });
    expect(placements(work).moves).toEqual({ e: { before: 'a' } });
  });

  it('moves a run, each by a passage that stays', () => {
    const work = build();
    work.movePassages(['a', 'b'], { uuid: 'd', edge: 'after' });
    expect(placements(work).moves).toEqual({
      a: { after: 'd' },
      b: { after: 'd' },
    });
  });

  it('moves only what is out of order when every passage is edited', () => {
    const work = build();
    ['a', 'b', 'c', 'd', 'e'].forEach((uuid) => work.store.markDirty(uuid));
    work.movePassages(['b'], { uuid: 'd', edge: 'after' });
    expect(Object.keys(placements(work).moves)).toHaveLength(1);
  });

  it('moves nothing once a move is undone', () => {
    const work = build();
    work.movePassages(['a'], { uuid: 'c', edge: 'after' });
    work.undo();
    expect(placements(work).moves).toEqual({});
  });

  it('never anchors a new passage on a moved one', () => {
    const work = build();
    work.movePassages(['a'], { uuid: 'c', edge: 'after' });
    const created = work.insert(
      { type: 'translation', content: [para('new')] },
      work.spine.indexOf('a') + 1,
    ).uuid;
    expect(placements(work).anchors).toEqual({ [created]: { after: 'c' } });
  });
});

describe('saveStackWork with a move', () => {
  beforeEach(() => {
    dataAccess.savePassagesWithDeletions.mockReset();
    dataAccess.getPassageSorts.mockReset();
  });

  it('sends the move, adopts the labels and reads the shifted sorts back', async () => {
    const work = build();
    work.movePassages(['a'], { uuid: 'c', edge: 'after' });
    dataAccess.savePassagesWithDeletions.mockResolvedValue({
      success: true,
      passages: [{ uuid: 'a', label: '3', sort: 13 }],
      renumberedPassages: [],
    });
    dataAccess.getPassageSorts.mockResolvedValue(
      new Map([
        ['d', 14],
        ['e', 15],
      ]),
    );

    expect((await saveStackWork(work)).outcome).toBe('saved');

    const call = dataAccess.savePassagesWithDeletions.mock.calls[0][0];
    expect(call.moves).toEqual({ a: { after: 'c' } });
    expect(call.passages.map((p: { uuid: string }) => p.uuid)).toEqual(['a']);
    expect(work.store.dirty()).toEqual([]);
    expect(
      work.spine.entries().map((entry) => `${entry.uuid}:${entry.sort}`),
    ).toEqual(['b:11', 'c:12', 'a:13', 'd:14', 'e:15', 'n:50']);
  });

  it('reads sorts back after a failed move', async () => {
    const work = build();
    work.movePassages(['a'], { uuid: 'c', edge: 'after' });
    dataAccess.savePassagesWithDeletions.mockResolvedValue({ success: false });
    dataAccess.getPassageSorts.mockResolvedValue(new Map());

    expect((await saveStackWork(work)).outcome).toBe('failed');
    expect(dataAccess.getPassageSorts).toHaveBeenCalled();
    expect(work.store.dirty()).toEqual(['a']);
  });
});
