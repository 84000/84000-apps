import { WorkDocument } from './work-document';
import { para, testSchema } from './schema.fixture';
import { meta } from './work-document.fixture';

/** A saved work of these labels: passages `p0`, `p1`… with stored sorts. */
const saved = (labels: string[], tohs: Record<number, string> = {}) => {
  const work = new WorkDocument({ workUuid: 'work-1', schema: testSchema });
  work.seedSpine(
    labels.map((label, i) => ({
      ...meta(`p${i}`, label),
      sort: 10 * (i + 1),
      ...(tohs[i] ? { toh: tohs[i] as never } : {}),
    })),
  );
  labels.forEach((_, i) => {
    work.store.create(`p${i}`, [para(`text ${i}`, `a-${i}`)]);
    work.store.peek(`p${i}`)?.markSynced();
  });
  return work;
};

const labels = (work: WorkDocument) =>
  work.spine.entries().map((entry) => entry.label);

const addAfter = (work: WorkDocument, uuid: string) =>
  work.insert({ type: 'translation' }, work.spine.indexOf(uuid) + 1).uuid;

const GAP = ['1.1.40', '1.1.41', '1.1.43', '1.1.44', '1.1.45'];

describe('deleting a passage that was never saved', () => {
  it('leaves a stored gap as it was', () => {
    const work = saved(GAP);
    const added = addAfter(work, 'p1');
    expect(labels(work)[2]).toBe('1.1.42');
    work.remove([added]);
    expect(labels(work)).toEqual(GAP);
  });

  it('leaves the gap when a split is merged back', () => {
    const work = saved(GAP);
    const tail = work.split('p1', 3)?.uuid ?? '';
    work.merge(tail);
    expect(labels(work)).toEqual(GAP);
  });

  it.each([
    ['no gap', ['1.1', '1.2', '1.3', '1.4']],
    ['a gap further on', ['1.1', '1.2', '1.3', '1.5', '1.6']],
    ['a wide gap', ['1.1', '1.4', '1.5']],
    ['a repeated label', ['1.1', '1.2', '1.2', '1.3']],
    ['child passages', ['1.1', '1.2', '1.2.1', '1.2.3', '1.3', '1.5']],
    ['a series that starts late', ['1.3', '1.4', '1.6']],
  ])('restores every label with %s', (_, stored) => {
    stored.forEach((_label, i) => {
      const work = saved(stored);
      work.remove([addAfter(work, `p${i}`)]);
      expect(labels(work)).toEqual(stored);
    });
  });

  it('restores the labels after one added first in its series', () => {
    const stored = ['n.1', 'n.2', 'n.4'];
    const work = saved(stored);
    const { uuid } = work.insert({ type: 'translation', label: 'n.1' }, 0);
    expect(labels(work)).toEqual(['n.1', 'n.2', 'n.3', 'n.4']);
    work.remove([uuid]);
    expect(labels(work)).toEqual(stored);
  });

  it('keeps per-text variants on one number', () => {
    const stored = ['1.1', '1.2', '1.2', '1.4'];
    const work = saved(stored, { 1: 'toh1', 2: 'toh2' });
    work.remove([addAfter(work, 'p0')]);
    expect(labels(work)).toEqual(stored);
  });

  it('leaves the labels as if only the other unsaved passage was added', () => {
    const only = saved(GAP);
    addAfter(only, 'p0');
    const both = saved(GAP);
    const first = addAfter(both, 'p0');
    const second = addAfter(both, first);
    const third = addAfter(both, 'p1');

    both.remove([third]);
    both.remove([first]);
    expect(labels(both)).toEqual(labels(only));
    both.remove([second]);
    expect(labels(both)).toEqual(GAP);
  });

  it('restores them when several are deleted at once', () => {
    const work = saved(GAP);
    const a = addAfter(work, 'p0');
    const b = addAfter(work, 'p3');
    work.remove([a, b]);
    expect(labels(work)).toEqual(GAP);
  });

  it('restores a child series whose parent an unsaved passage moved', () => {
    const work = saved(['1.1', '1.2', '1.2.1', '1.2.3', '1.3']);
    const parent = addAfter(work, 'p0');
    const child = addAfter(work, 'p2');
    work.remove([child]);
    expect(labels(work)).toEqual([
      '1.1',
      '1.2',
      '1.3',
      '1.3.1',
      '1.3.3',
      '1.4',
    ]);
    work.remove([parent]);
    expect(labels(work)).toEqual(['1.1', '1.2', '1.2.1', '1.2.3', '1.3']);
  });

  it('restores child passages an unsaved one came between', () => {
    const stored = ['1.1', '1.2', '1.2.2', '1.2.3', '1.3'];
    const work = saved(stored);
    const between = addAfter(work, 'p1');
    const first = addAfter(work, 'p0');
    work.remove([first]);
    work.remove([between]);
    expect(labels(work)).toEqual(stored);
  });

  it('undoes and redoes to the labels each step had', () => {
    const work = saved(GAP);
    const added = addAfter(work, 'p0');
    const shifted = labels(work);
    work.remove([added]);
    work.undo();
    expect(labels(work)).toEqual(shifted);
    work.undo();
    expect(labels(work)).toEqual(GAP);
    work.redo();
    expect(labels(work)).toEqual(shifted);
    work.redo();
    expect(labels(work)).toEqual(GAP);
  });

  it('leaves the gap when it is moved away before it is deleted', () => {
    const work = saved(GAP);
    const added = addAfter(work, 'p1');
    work.movePassages([added], { uuid: 'p3', edge: 'after' });
    expect(labels(work)).toEqual([...GAP.slice(0, 4), '1.1.45', '1.1.46']);
    work.remove([added]);
    expect(labels(work)).toEqual(GAP);
  });
});

describe('deleting a saved passage', () => {
  it('still closes up the series, gap and all', () => {
    const work = saved(GAP);
    work.remove(['p0']);
    expect(labels(work)).toEqual(['1.1.40', '1.1.41', '1.1.42', '1.1.43']);
  });

  it('keeps the series closed when an unsaved one is deleted after', () => {
    const work = saved(GAP);
    const before = addAfter(work, 'p0');
    work.remove(['p1']);
    expect(labels(work)).toEqual([
      '1.1.40',
      '1.1.41',
      '1.1.42',
      '1.1.43',
      '1.1.44',
    ]);
    work.remove([addAfter(work, 'p2')]);
    work.remove([before]);
    expect(labels(work)).toEqual(['1.1.40', '1.1.41', '1.1.42', '1.1.43']);
  });

  it('leaves the gap again once that delete is undone', () => {
    const work = saved(GAP);
    work.remove(['p0']);
    work.undo();
    expect(labels(work)).toEqual(GAP);
    work.remove([addAfter(work, 'p1')]);
    expect(labels(work)).toEqual(GAP);
  });
});

/** Save the work as it stands, with `during` run while the save is out. */
const save = (work: WorkDocument, during: () => void = () => undefined) => {
  const deleted = work.spine.removedSinceSave();
  const created = work.spine
    .entries()
    .filter((entry) => entry.sort === undefined)
    .map((entry) => entry.uuid);
  // The server ends up with every label as sent.
  const sent = work.spine.entries();
  during();
  work.spine.settleSave({ deleted, created });
  work.spine.adoptSorts(
    new Map(sent.map(({ uuid }, i) => [uuid, 10 * (i + 1)])),
  );
  work.spine.noteStoredLabels(sent);
};

describe('labels across a save', () => {
  const four = ['1', '2', '3', '4'];

  it('goes back to the stored labels after a saved delete is undone', () => {
    const work = saved(four);
    work.remove(['p1']);
    save(work);
    work.undo();
    expect(labels(work)).toEqual(four);
    work.remove(['p1']);
    expect(labels(work)).toEqual(['1', '2', '3']);
  });

  it('does the same when it is undone during the save', () => {
    const work = saved(four);
    work.remove(['p1']);
    save(work, () => work.undo());
    work.remove(['p1']);
    expect(labels(work)).toEqual(['1', '2', '3']);
  });

  it('goes back to what was saved, for one added during the save', () => {
    const work = saved(['1', '2', '3']);
    addAfter(work, 'p0');
    let late = '';
    save(work, () => {
      late = addAfter(work, 'p1');
    });
    expect(labels(work)).toEqual(['1', '2', '3', '4', '5']);
    work.remove([late]);
    expect(labels(work)).toEqual(four);
  });

  it('keeps the series closed after a saved insert is undone', () => {
    const work = saved(['1', '2', '3']);
    addAfter(work, 'p0');
    save(work);
    work.undo();
    expect(labels(work)).toEqual(['1', '2', '3']);
    work.remove([addAfter(work, 'p0')]);
    expect(labels(work)).toEqual(['1', '2', '3']);
  });

  it('still holds a saved insert as saved once undone and redone', () => {
    const work = saved(['1', '2', '4']);
    const added = addAfter(work, 'p0');
    save(work);
    const stored = labels(work);
    work.undo();
    work.redo();
    work.remove([addAfter(work, 'p1')]);
    expect(labels(work)).toEqual(stored);
    work.remove([added]);
    expect(work.spine.removedSinceSave()).toEqual([added]);
  });

  it('keeps a rename undone after its save', () => {
    const work = saved(['1', '2', '3']);
    work.setLabel('p1', '7');
    save(work);
    work.undo();
    work.remove([addAfter(work, 'p0')]);
    expect(labels(work)).toEqual(['1', '2', '3']);
  });
});

describe('labels given by hand', () => {
  it.each(['2.1', '5', '1.2.7'])(
    'restores the series of an unsaved passage renamed %s',
    (name) => {
      const stored = ['1.1', '1.2', '1.3'];
      const work = saved(stored);
      const added = addAfter(work, 'p0');
      work.setLabel(added, name);
      work.remove([added]);
      expect(labels(work)).toEqual(stored);
    },
  );
});

it('restores a long series once for a bulk delete', () => {
  const work = saved(Array.from({ length: 300 }, (_, i) => `1.${i + 1}`));
  const stored = labels(work);
  const added: string[] = [];
  for (let i = 0; i < 30; i++) added.push(addAfter(work, 'p0'));
  let changes = 0;
  work.spine.doc.on('update', () => (changes += 1));
  const meta = jest.spyOn(work.spine, 'entries');
  work.remove(added);
  expect(labels(work)).toEqual(stored);
  expect(changes).toBe(1);
  // Once for the delete, however many passages, and once for `labels`.
  expect(meta.mock.calls.length).toBeLessThan(10);
});

describe('deleting an unsaved passage with other changes pending', () => {
  const NESTED = ['1', '2', '2.1', '3'];

  it('leaves a moved child under its new parent', () => {
    const work = saved(NESTED);
    expect(work.movePassages(['p2'], { uuid: 'p3', edge: 'after' })).toBe(true);
    const moved = labels(work);
    work.remove([addAfter(work, 'p0')]);
    expect(labels(work)).toEqual(moved);
  });

  it('leaves the label given to a child by hand', () => {
    const work = saved(NESTED);
    const added = addAfter(work, 'p0');
    work.setLabel('p2', '9.7');
    work.remove([added]);
    expect(labels(work)).toEqual(['1', '2', '9.7', '3']);
  });

  it('leaves children closed up after a saved one is deleted', () => {
    const work = saved(['1', '2', '2.1', '2.2', '2.3', '3']);
    work.remove(['p3']);
    work.remove([addAfter(work, 'p0')]);
    expect(labels(work)).toEqual(['1', '2', '2.1', '2.2', '3']);
  });

  it('repeats no label after a saved insert is undone', () => {
    const work = saved(['1', '2', '4', '5']);
    addAfter(work, 'p0');
    save(work);
    work.undo();
    const undone = labels(work);
    work.remove([addAfter(work, 'p2')]);
    expect(labels(work)).toEqual(undone);
  });

  it('goes back after a rename is undone and never saved', () => {
    const work = saved(['1', '2', '3']);
    const added = addAfter(work, 'p0');
    work.setLabel('p2', '9');
    work.undo();
    work.remove([added]);
    expect(labels(work)).toEqual(['1', '2', '3']);
  });

  it('goes back to what was saved after a rename during it is undone', () => {
    const work = saved(['1', '2', '3']);
    addAfter(work, 'p0');
    save(work, () => work.setLabel('p1', '9'));
    work.undo();
    work.remove([addAfter(work, 'p0')]);
    expect(labels(work)).toEqual(['1', '2', '3', '4']);
  });
});

describe('labels that deleting an unsaved passage leaves alone', () => {
  const addLast = (work: WorkDocument) =>
    work.insert({ type: 'translation' }, work.spine.length).uuid;

  it('keeps the label of a passage put back after its delete was saved', () => {
    const stored = ['1', '3', '4'];
    const work = saved(stored);
    work.remove(['p1']);
    save(work);
    work.undo();
    expect(labels(work)).toEqual(stored);
    work.remove([addLast(work)]);
    expect(labels(work)).toEqual(stored);
  });

  it('does not number a tab on from the one before it', () => {
    const work = new WorkDocument({ workUuid: 'work-1', schema: testSchema });
    work.seedSpine(
      ['8', '9', '1', '2'].map((label, i) => ({
        ...meta(`p${i}`, label, i < 2 ? 'translation' : 'endnotes'),
        sort: i + 1,
      })),
    );
    const note = work.insert({ type: 'endnotes', label: '1' }, 2);
    const before = labels(work);
    expect(before.slice(2)).toEqual(['1', '2', '3']);
    const last = work.insert({ type: 'endnotes' }, work.spine.length);
    work.remove([last.uuid]);
    expect(labels(work)).toEqual(before);
    work.remove([note.uuid]);
    expect(labels(work)).toEqual(['8', '9', '1', '2']);
  });

  it('takes the saved label of a passage deleted during the save', () => {
    const work = saved(['1', '2', '3']);
    addAfter(work, 'p0');
    save(work, () => work.remove(['p1']));
    work.undo();
    expect(labels(work)).toEqual(['1', '2', '3', '4']);
    work.remove([addLast(work)]);
    expect(labels(work)).toEqual(['1', '2', '3', '4']);
  });

  it('restores a gap beside a passage put back after its delete', () => {
    const stored = ['1', '3', '4'];
    const work = saved(stored);
    work.remove(['p2']);
    save(work);
    work.undo();
    work.remove([addAfter(work, 'p0')]);
    expect(labels(work)).toEqual(stored);
  });

  it('gives the name of a deleted passage to no other', () => {
    const work = saved(['1', '2']);
    work.insert({ type: 'translation', label: '1.1' }, 1);
    const { uuid } = work.insert({ type: 'translation', label: '1.1' }, 1);
    work.setLabel(uuid, '1.7');
    work.remove([uuid]);
    expect(labels(work)).toEqual(['1', '1.1', '2']);
  });

  it('restores a gap after a renamed unsaved passage', () => {
    const work = saved(['1', '3', '4']);
    const added = addAfter(work, 'p0');
    work.setLabel(added, '7');
    work.remove([added]);
    expect(labels(work)).toEqual(['1', '3', '4']);
  });
});

it('writes nothing to the spine for a save that changed no label', () => {
  const work = saved(['1', '2', '3']);
  let updates = 0;
  work.spine.doc.on('update', () => (updates += 1));
  work.spine.noteStoredLabels(work.spine.entries());
  expect(updates).toBe(0);
});
