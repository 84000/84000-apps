import { Schema } from '@tiptap/pm/model';
import { WorkDocument } from '@eightyfourthousand/lib-doc-model';

import { applyServerPassages, saveStackWork } from './stack-save';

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

const edit = (work: WorkDocument, uuid: string, text: string) =>
  work.store
    .ensure(uuid)
    .replaceContent({ type: 'doc', content: [para(text)] });

describe('saveStackWork with stored versions', () => {
  beforeEach(() => {
    dataAccess.savePassagesWithDeletions.mockReset();
    dataAccess.getPassageSorts.mockReset();
  });

  /** A work of two saved passages, read at versions 7 and 9. */
  const versioned = () => {
    const work = new WorkDocument({ workUuid: 'w1', schema });
    work.seedSpine([
      { uuid: 'a', label: '1.1', type: 'translation', sort: 1 },
      { uuid: 'b', label: '1.2', type: 'translation', sort: 2 },
    ]);
    work.store.create('a', [para('a')], 7);
    work.store.create('b', [para('b')], 9);
    return work;
  };
  const sentVersions = () =>
    dataAccess.savePassagesWithDeletions.mock.calls[0][0].expectedVersions;

  it('sends the version each passage was loaded at, and none for a new one', async () => {
    const work = versioned();
    edit(work, 'a', 'changed');
    work.remove(['b']);
    const created = work.split('a', 1)?.uuid ?? '';
    dataAccess.savePassagesWithDeletions.mockResolvedValue({ success: true });
    dataAccess.getPassageSorts.mockResolvedValue(new Map());

    await saveStackWork(work);

    expect(sentVersions()).toEqual({ a: 7, b: 9, [created]: null });
  });

  it('does not check a passage whose source gave no version', async () => {
    const work = new WorkDocument({ workUuid: 'w1', schema });
    work.seedSpine([{ uuid: 'p0', label: '1', type: 'translation', sort: 1 }]);
    work.store.create('p0', [para('p0')]);
    edit(work, 'p0', 'changed');
    dataAccess.savePassagesWithDeletions.mockResolvedValue({ success: true });

    await saveStackWork(work);

    expect(sentVersions()).toEqual({});
  });

  it('checks such a passage from the version its first save left', async () => {
    const work = new WorkDocument({ workUuid: 'w1', schema });
    work.seedSpine([{ uuid: 'p0', label: '1', type: 'translation', sort: 1 }]);
    work.store.create('p0', [para('p0')]);
    edit(work, 'p0', 'changed');
    dataAccess.savePassagesWithDeletions.mockResolvedValue({
      success: true,
      versions: [{ uuid: 'p0', before: 5, after: 6 }],
    });

    await saveStackWork(work);

    expect(work.store.peek('p0')?.storedVersion).toBe(6);
  });

  it('takes in the versions the save left, for passages it started from', async () => {
    const work = versioned();
    edit(work, 'a', 'changed');
    dataAccess.savePassagesWithDeletions.mockResolvedValue({
      success: true,
      versions: [
        { uuid: 'a', before: 7, after: 12 },
        // Renumbered by the save, but changed elsewhere since it was loaded.
        { uuid: 'b', before: 10, after: 13 },
      ],
    });

    await saveStackWork(work);

    expect(work.store.peek('a')?.storedVersion).toBe(12);
    expect(work.store.peek('b')?.storedVersion).toBe(9);
  });

  it('settles nothing on a conflict, and names the passages by label', async () => {
    const work = versioned();
    edit(work, 'a', 'changed');
    dataAccess.savePassagesWithDeletions.mockResolvedValue({
      success: false,
      error: 'Nothing was saved: passages changed since they were read: a',
      conflict: { passageUuids: ['a'] },
    });

    expect(await saveStackWork(work)).toEqual({
      outcome: 'conflict',
      conflict: { passages: ['1.1'] },
    });
    expect(work.store.dirty()).toEqual(['a']);
    expect(work.store.peek('a')?.storedVersion).toBe(7);
  });

  it('takes in the version of a passage the server rewrote', () => {
    const work = versioned();
    applyServerPassages(work, [
      { uuid: 'a', json: { attrs: { version: 20 }, content: [para('x')] } },
    ]);
    expect(work.store.peek('a')?.storedVersion).toBe(20);
  });

  // Its next save is then refused rather than let through unchecked.
  it('keeps the version it held when the server gives none', () => {
    const work = versioned();
    applyServerPassages(work, [{ uuid: 'a', json: { content: [para('x')] } }]);
    expect(work.store.peek('a')?.storedVersion).toBe(7);
  });
});
