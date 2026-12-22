import { Schema } from '@tiptap/pm/model';
import { WorkDocument } from '@eightyfourthousand/lib-doc-model';

import { saveStackWork, unsavedStackChanges } from './stack-save';

// See stack-save.spec.ts: building the stack schema reaches
// `data-access/ssr` through two client barrels that leak it.
jest.mock('next/server', () => ({
  NextRequest: class {},
  NextResponse: class {},
}));
jest.mock('resend', () => ({ Resend: class {} }));

jest.mock('@eightyfourthousand/data-access', () => ({
  ...jest.requireActual('@eightyfourthousand/data-access'),
  createBrowserClient: jest.fn(() => ({})),
  savePassagesWithDeletions: jest.fn(),
  getPassageSorts: jest.fn(),
}));

const { savePassagesWithDeletions: send } = jest.requireMock(
  '@eightyfourthousand/data-access',
) as { savePassagesWithDeletions: jest.Mock };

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

/** 1.1, 1.3, 1.4, 1.5, renumbered from the second. Only `p1` is held. */
const renumbered = () => {
  const work = new WorkDocument({ workUuid: 'w1', schema });
  work.seedSpine(
    ['1.1', '1.3', '1.4', '1.5'].map((label, i) => ({
      uuid: `p${i}`,
      label,
      type: 'translation' as const,
      sort: i + 1,
    })),
  );
  work.store.create('p1', [para('one')]);
  work.renumberFrom('p1');
  return work;
};
const labels = (work: WorkDocument) =>
  work.spine.entries().map((entry) => entry.label);
const sent = (call = 0) => send.mock.calls[call][0];
const OLD = ['1.1', '1.3', '1.4', '1.5'];
const NEW = ['1.1', '1.2', '1.3', '1.4'];

describe('saving a renumbered series', () => {
  beforeEach(() => send.mockReset());

  it('stores labels alone, without loading the passages', async () => {
    const work = renumbered();
    expect(unsavedStackChanges(work)).toBe(3);
    send.mockResolvedValue({ success: true });

    expect(await saveStackWork(work)).toEqual({ outcome: 'saved' });
    expect(sent().passages).toEqual([]);
    expect(sent().relabels).toEqual([
      { uuid: 'p1', label: '1.2', from: ['1.3'] },
      { uuid: 'p2', label: '1.3', from: ['1.4'] },
      { uuid: 'p3', label: '1.4', from: ['1.5'] },
    ]);
    expect(unsavedStackChanges(work)).toBe(0);
    expect(await saveStackWork(work)).toEqual({ outcome: 'none' });
  });

  it('sends an edited passage with its new label', async () => {
    const work = renumbered();
    work.store
      .ensure('p1')
      .replaceContent({ type: 'doc', content: [para('changed')] });
    expect(unsavedStackChanges(work)).toBe(3);
    send.mockResolvedValue({ success: true });

    await saveStackWork(work);
    expect(sent().passages).toEqual([
      expect.objectContaining({ uuid: 'p1', label: '1.2' }),
    ]);
    // Its label is checked for a change elsewhere like the others'.
    expect(sent().relabels).toContainEqual({
      uuid: 'p1',
      label: '1.2',
      from: ['1.3'],
    });
    expect(unsavedStackChanges(work)).toBe(0);
  });

  // The server renumbers after a delete from the labels it has, so it must be
  // told of a passage whose shown label is back at its stored one.
  it('sends the whole series with a delete', async () => {
    const work = new WorkDocument({ workUuid: 'w1', schema });
    work.seedSpine(
      ['1.1', '1.2', '1.2', '1.3', '2.1'].map((label, i) => ({
        uuid: `p${i}`,
        label,
        type: 'translation' as const,
        sort: i + 1,
      })),
    );
    work.store.create('p1', [para('one')]);
    work.renumberFrom('p2');
    work.remove(['p1']);
    expect(labels(work)).toEqual(['1.1', '1.2', '1.3', '2.1']);
    send.mockResolvedValue({ success: true });

    await saveStackWork(work);
    expect(sent().relabels).toEqual([
      { uuid: 'p0', label: '1.1', from: ['1.1'] },
      { uuid: 'p2', label: '1.2', from: ['1.2'] },
      { uuid: 'p3', label: '1.3', from: ['1.3'] },
    ]);
  });

  // Without it the server would renumber the last passage itself.
  it('says its labels are final when every passage left is edited', async () => {
    const work = new WorkDocument({ workUuid: 'w1', schema });
    work.seedSpine(
      ['1.1', '1.4', '1.5'].map((label, i) => ({
        uuid: `p${i}`,
        label,
        type: 'translation' as const,
        sort: i + 1,
      })),
    );
    ['one', 'two', 'three'].forEach((text, i) =>
      work.store.create(`p${i}`, [para(text)]),
    );
    work.renumberFrom('p1');
    work.remove(['p1']);
    ['p0', 'p2'].forEach((uuid) => work.store.peek(uuid)?.markDirty());
    expect(labels(work)).toEqual(['1.1', '1.2']);
    send.mockResolvedValue({ success: true });

    await saveStackWork(work);
    expect(sent().passages).toHaveLength(2);
    expect(sent().relabels).toContainEqual({
      uuid: 'p2',
      label: '1.2',
      from: ['1.5'],
    });
  });

  it.each([
    ['a failure', { success: false, error: 'no' }, 'failed'],
    [
      'a conflict',
      { success: false, error: 'no', conflict: { passageUuids: ['p2'] } },
      'conflict',
    ],
  ])('keeps the renumbering after %s', async (_, answer, outcome) => {
    const work = renumbered();
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    send.mockResolvedValue(answer);
    expect((await saveStackWork(work)).outcome).toBe(outcome);
    expect(labels(work)).toEqual(NEW);
    expect(unsavedStackChanges(work)).toBe(3);
  });

  it('keeps an undo made while the save runs', async () => {
    const work = renumbered();
    send.mockImplementation(async () => {
      work.undo();
      return {
        success: true,
        renumberedPassages: sent().relabels,
      };
    });
    await saveStackWork(work);
    expect(labels(work)).toEqual(OLD);
    expect(unsavedStackChanges(work)).toBe(3);

    send.mockResolvedValue({ success: true });
    await saveStackWork(work);
    expect(sent(1).relabels).toContainEqual({
      uuid: 'p1',
      label: '1.3',
      from: ['1.2'],
    });
  });

  it('sends the old labels again when undone after a lost answer', async () => {
    const work = renumbered();
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    send.mockResolvedValue({ success: false, outcomeUnknown: true });
    const report = await saveStackWork(work);
    expect(report.unconfirmed?.replayable).toBe(true);
    expect(report.unconfirmed?.newerChanges()).toBe(0);

    work.undo();
    expect(report.unconfirmed?.newerChanges()).toBe(3);
    send.mockResolvedValue({ success: true });
    await saveStackWork(work);
    expect(sent(1).relabels.map((row: { label: string }) => row.label)).toEqual(
      ['1.3', '1.4', '1.5'],
    );
  });

  it('counts an undo of an edited passage after a lost answer', async () => {
    const work = renumbered();
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    work.store.peek('p1')?.markDirty();
    send.mockResolvedValue({ success: false, outcomeUnknown: true });
    const report = await saveStackWork(work);
    expect(report.unconfirmed?.newerChanges()).toBe(0);
    work.undo();
    expect(report.unconfirmed?.newerChanges()).toBe(3);
  });

  it('counts an undo on a passage first sent by a save whose answer was lost', async () => {
    const work = renumbered();
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    const { uuid } = work.insert({ type: 'translation' }, 1);
    work.store.ensure(uuid).replaceContent({
      type: 'doc',
      content: [para('new')],
    });
    work.setLabel(uuid, '1.8');
    work.renumberFrom(uuid);
    expect(work.spine.meta(uuid)?.label).toBe('1.2');
    send.mockResolvedValue({ success: false, outcomeUnknown: true });
    const report = await saveStackWork(work);
    expect(sent().relabels).toContainEqual({ uuid, label: '1.2' });
    expect(report.unconfirmed?.newerChanges()).toBe(0);
    work.undo();
    expect(work.spine.meta(uuid)?.label).toBe('1.8');
    expect(report.unconfirmed?.newerChanges()).toBeGreaterThan(0);
  });

  // Nothing renumbered is left, so the rest is the server's to number.
  it('sends no labels once what was renumbered is deleted', async () => {
    const work = renumbered();
    work.remove(['p1', 'p2', 'p3']);
    send.mockResolvedValue({ success: true });
    await saveStackWork(work);
    expect(sent().relabels ?? []).toEqual([]);
  });
});
