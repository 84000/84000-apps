import { WorkDocument } from './work-document';
import { para, testSchema } from './schema.fixture';
import { meta } from './work-document.fixture';

const GAPS = ['1.1', '1.2', '1.4', '1.5', '1.7', '2.1'];
const CLOSED = ['1.1', '1.2', '1.3', '1.4', '1.5', '2.1'];

const build = (labels = GAPS) => {
  const work = new WorkDocument({ workUuid: 'work-1', schema: testSchema });
  work.seedSpine(
    labels.map((label, i) => ({ ...meta(`p${i}`, label), sort: 10 * (i + 1) })),
  );
  labels.forEach((_, i) => {
    work.store.create(`p${i}`, [para(`text ${i}`, `a-${i}`)]);
    work.store.peek(`p${i}`)?.markSynced();
  });
  return work;
};

const labels = (work: WorkDocument) =>
  work.spine.entries().map((entry) => entry.label);
const toStore = (work: WorkDocument) =>
  work.spine.labelsToStore().map(({ uuid, label }) => `${uuid}=${label}`);

/** What a save that succeeds does to the labels it stores. */
const send = (work: WorkDocument) => {
  const sent = work.spine.labelsToStore();
  work.spine.noteSaveSent();
  return () => work.spine.noteStoredLabels(sent);
};
const save = (work: WorkDocument) => {
  send(work)();
  work.spine.noteSaveAnswered();
};

const addAfter = (work: WorkDocument, uuid: string) =>
  work.insert({ type: 'translation' }, work.spine.indexOf(uuid) + 1).uuid;

describe('renumberFrom', () => {
  it('closes every gap from there on and stores only what changed', () => {
    const work = build();
    expect(work.renumberFrom('p2')).toBe(true);
    expect(labels(work)).toEqual(CLOSED);
    expect(work.spine.labelsToStore()).toEqual([
      { uuid: 'p2', label: '1.3', from: ['1.4'] },
      { uuid: 'p3', label: '1.4', from: ['1.5'] },
      { uuid: 'p4', label: '1.5', from: ['1.7'] },
    ]);
    expect(work.store.dirty()).toEqual([]);
  });

  // The Save button is offered from what an observer sees.
  it('shows observers what is left to store, when made and when undone', () => {
    const work = build();
    let seen = 0;
    const stop = work.spine.observe(() => {
      seen = toStore(work).length;
    });
    work.renumberFrom('p2');
    expect(seen).toBe(3);
    save(work);
    seen = 0;
    work.undo();
    expect(seen).toBe(3);
    stop();
  });

  it('does nothing where the numbering is right', () => {
    const work = build(CLOSED);
    expect(work.renumberFrom('p2')).toBe(false);
    expect(work.undo()).toBeNull();
  });

  it('leaves nothing to save when undone before a save', () => {
    const work = build();
    work.renumberFrom('p2');
    work.undo();
    expect(labels(work)).toEqual(GAPS);
    expect(toStore(work)).toEqual([]);
    work.redo();
    expect(labels(work)).toEqual(CLOSED);
    expect(toStore(work)).toHaveLength(3);
  });

  it('stores the old labels when undone after a save, and the new when redone', () => {
    const work = build();
    work.renumberFrom('p2');
    save(work);
    expect(toStore(work)).toEqual([]);

    work.undo();
    expect(labels(work)).toEqual(GAPS);
    expect(toStore(work)).toEqual(['p2=1.4', 'p3=1.5', 'p4=1.7']);
    work.redo();
    expect(toStore(work)).toEqual([]);
    work.undo();
    expect(toStore(work)).toHaveLength(3);
    save(work);
    expect(toStore(work)).toEqual([]);
    work.redo();
    expect(toStore(work)).toEqual(['p2=1.3', 'p3=1.4', 'p4=1.5']);
  });

  it('keeps an undo made while the save is on its way', () => {
    const work = build();
    work.renumberFrom('p2');
    const answered = send(work);
    work.undo();
    answered();
    expect(labels(work)).toEqual(GAPS);
    expect(toStore(work)).toHaveLength(3);
  });

  it('stores the old labels for passages loaded again after an undo', () => {
    const work = build();
    work.renumberFrom('p2');
    save(work);
    work.spine.remove(['p3', 'p4'], { renumber: false });
    work.undo();
    expect(toStore(work)).toEqual(['p2=1.4', 'p3=1.5', 'p4=1.7']);

    work.spine.insert({ ...meta('p3', '1.4'), sort: 40 }, 3, {
      renumber: false,
    });
    expect(work.spine.meta('p3')?.label).toBe('1.5');
    expect(work.spine.labelsToStore()[1]).toEqual({
      uuid: 'p3',
      label: '1.5',
      from: ['1.4'],
    });
  });

  it('stores labels that match when adding to the series afterwards', () => {
    const work = build(['1.1', '1.3', '1.4', '1.4', '1.5']);
    work.renumberFrom('p1');
    const added = addAfter(work, 'p0');
    expect(labels(work)).toEqual(['1.1', '1.2', '1.3', '1.4', '1.5', '1.6']);
    // `p1` is back at its stored label.
    expect(toStore(work)).toEqual(['p3=1.5', 'p4=1.6']);
    work.undo();
    expect(work.spine.meta(added)).toBeNull();
    expect(labels(work)).toEqual(['1.1', '1.2', '1.3', '1.4', '1.5']);
  });

  it('keeps the new numbers when a passage added afterwards is deleted', () => {
    const work = build();
    work.renumberFrom('p2');
    work.remove([addAfter(work, 'p2')]);
    expect(labels(work)).toEqual(CLOSED);
    expect(toStore(work)).toEqual(['p2=1.3', 'p3=1.4', 'p4=1.5']);
  });

  it('puts a passage deleted afterwards back with its new number to store', () => {
    const work = build();
    work.renumberFrom('p2');
    work.remove(['p3']);
    expect(labels(work)).toEqual(['1.1', '1.2', '1.3', '1.4', '2.1']);
    expect(toStore(work)).toEqual(['p2=1.3', 'p4=1.4']);
    work.undo();
    expect(labels(work)).toEqual(CLOSED);
    expect(toStore(work)).toEqual(['p2=1.3', 'p3=1.4', 'p4=1.5']);
  });

  it('stores every shown label a later delete changed in another place', () => {
    const work = build();
    work.renumberFrom('p2');
    work.remove(['p0']);
    const shown = new Map(
      work.spine.entries().map(({ uuid, label }) => [uuid, label]),
    );
    expect([...shown.values()]).toEqual(['1.1', '1.2', '1.3', '1.4', '2.1']);
    expect(toStore(work)).toEqual(
      expect.arrayContaining(['p1=1.1', 'p2=1.2', 'p3=1.3', 'p4=1.4']),
    );
  });

  it('drops a passage deleted, put back and deleted again around a save', () => {
    const work = build();
    work.renumberFrom('p2');
    work.remove(['p3']);
    const answered = send(work);
    work.undo();
    work.spine.settleSave({ deleted: ['p3'], created: [] });
    answered();
    work.redo();
    expect(toStore(work).some((row) => row.startsWith('p3'))).toBe(false);
  });

  it('keeps a gap elsewhere when a passage added there is deleted', () => {
    const work = build(['1.1', '1.3', '2.1', '2.3']);
    work.renumberFrom('p1');
    work.remove([addAfter(work, 'p2')]);
    expect(labels(work)).toEqual(['1.1', '1.2', '2.1', '2.3']);
  });

  it('undoes a second renumbering without the first', () => {
    const work = build(['1.1', '1.3', '2.1', '2.3']);
    work.renumberFrom('p1');
    work.renumberFrom('p3');
    work.undo();
    expect(labels(work)).toEqual(['1.1', '1.2', '2.1', '2.3']);
    expect(toStore(work)).toEqual(['p1=1.2']);
  });

  it('undoes a second renumbering of the same passages after a save', () => {
    const work = build(['1.1', '1.3', '1.3.4']);
    work.renumberFrom('p1');
    work.renumberFrom('p2');
    expect(labels(work)).toEqual(['1.1', '1.2', '1.2.1']);
    save(work);
    work.undo();
    expect(labels(work)).toEqual(['1.1', '1.2', '1.2.4']);
    expect(toStore(work)).toEqual(['p2=1.2.4']);
  });

  // Either label may be stored then, and any other is somebody else's.
  it('allows for both labels after a save that may not have been applied', () => {
    const work = build();
    work.renumberFrom('p2');
    work.spine.noteSaveSent();
    work.spine.doubtStoredLabels(work.spine.labelsToStore());
    expect(toStore(work)).toEqual(['p2=1.3', 'p3=1.4', 'p4=1.5']);
    work.undo();
    expect(toStore(work)).toEqual(['p2=1.4', 'p3=1.5', 'p4=1.7']);
    expect(work.spine.labelsToStore()[0].from).toEqual(['1.4', '1.3']);

    save(work);
    expect(toStore(work)).toEqual([]);
  });

  it('knows what the server had for passages unloaded before an undo', () => {
    const work = build();
    work.renumberFrom('p2');
    save(work);
    work.spine.remove(['p3'], { renumber: false });
    work.undo();
    const waiting = () =>
      work.spine.labelsToStore().find(({ uuid }) => uuid === 'p3');
    expect(waiting()).toEqual({ uuid: 'p3', label: '1.5', from: ['1.4'] });

    // Relabelled by somebody else before it is loaded again.
    work.spine.insert({ ...meta('p3', '1.9'), sort: 40 }, 3, {
      renumber: false,
    });
    expect(waiting()).toEqual({ uuid: 'p3', label: '1.5', from: ['1.4'] });
  });

  it('allows for only the stored label once a save is known to have failed', () => {
    const work = build();
    work.renumberFrom('p2');
    work.spine.noteSaveSent();
    const failed = work.spine.doubtStoredLabels(work.spine.labelsToStore());
    failed();
    expect(work.spine.labelsToStore()[0].from).toEqual(['1.4']);
  });

  it('takes the label the server has after an undo and redo while unloaded', () => {
    const work = build();
    work.renumberFrom('p2');
    save(work);
    work.spine.remove(['p3'], { renumber: false });
    work.undo();
    work.redo();
    work.spine.insert({ ...meta('p3', '1.9'), sort: 40 }, 3, {
      renumber: false,
    });
    expect(work.spine.meta('p3')).toMatchObject({
      label: '1.9',
      storedLabel: '1.9',
    });
  });

  it('takes it too after a save that failed meanwhile', () => {
    const work = build();
    work.renumberFrom('p2');
    save(work);
    work.spine.remove(['p3'], { renumber: false });
    work.undo();
    work.spine.noteSaveSent();
    work.redo();
    work.spine.noteSaveAnswered();
    work.spine.insert({ ...meta('p3', '1.9'), sort: 40 }, 3, {
      renumber: false,
    });
    expect(work.spine.meta('p3')?.label).toBe('1.9');
  });

  it('holds its passages while a save of them is on its way', () => {
    const work = build();
    work.renumberFrom('p2');
    const answered = send(work);
    work.undo();
    expect(work.spine.holdsLabels(['p2', 'p3', 'p4'])).toBe(true);
    answered();
    work.spine.noteSaveAnswered();
    expect(work.spine.holdsLabels(['p2', 'p3', 'p4'])).toBe(true);
    expect(work.spine.holdsLabels(['p0', 'p5'])).toBe(false);
    save(work);
    work.spine.noteSaveAnswered();
    expect(work.spine.holdsLabels(['p2', 'p3', 'p4'])).toBe(false);
  });
});
