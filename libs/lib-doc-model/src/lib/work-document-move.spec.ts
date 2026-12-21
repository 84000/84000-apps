import { WorkDocument } from './work-document';
import { para, testSchema } from './schema.fixture';
import { meta } from './work-document.fixture';

/** A work seeded with these passages, each holding one paragraph. */
const workOf = (rows: [string, string, string?, string?][]) => {
  const work = new WorkDocument({ workUuid: 'work-1', schema: testSchema });
  work.seedSpine(
    rows.map(([uuid, label, type, toh]) => ({
      ...meta(uuid, label, type),
      ...(toh ? { toh } : {}),
    })),
  );
  rows.forEach(([uuid]) => work.store.create(uuid, [para(uuid, `a-${uuid}`)]));
  rows.forEach(([uuid]) => work.store.peek(uuid)?.markSynced());
  return work;
};

const labelled = (work: WorkDocument) =>
  work.spine.entries().map((entry) => `${entry.uuid}=${entry.label}`);

const chapter = () =>
  workOf([
    ['a', '1.1'],
    ['b', '1.2'],
    ['b1', '1.2.1'],
    ['b2', '1.2.2'],
    ['c', '1.3'],
    ['d', '1.4'],
    ['n1', '1', 'endnotes'],
  ]);

describe('WorkDocument.movePassages', () => {
  it('moves a passage with its children and renumbers both places', () => {
    const work = chapter();
    expect(work.movePassages(['b'], { uuid: 'd', edge: 'after' })).toBe(true);
    expect(labelled(work)).toEqual([
      'a=1.1',
      'c=1.2',
      'd=1.3',
      'b=1.4',
      'b1=1.4.1',
      'b2=1.4.2',
      'n1=1',
    ]);
  });

  it('moves a run up; children it passes follow their parent', () => {
    const work = chapter();
    expect(work.movePassages(['c', 'd'], { uuid: 'a', edge: 'after' })).toBe(
      true,
    );
    expect(labelled(work)).toEqual([
      'a=1.1',
      'c=1.2',
      'd=1.3',
      'b=1.4',
      'b1=1.4.1',
      'b2=1.4.2',
      'n1=1',
    ]);
  });

  it('lands after the children of the passage it follows', () => {
    const work = chapter();
    work.movePassages(['d'], { uuid: 'b', edge: 'after' });
    expect(work.spine.uuids()).toEqual(['a', 'b', 'b1', 'b2', 'd', 'c', 'n1']);
  });

  it('moves an endnote with its per-Toh variants, which keep one number', () => {
    const work = workOf([
      ['n1', 'n.1', 'endnotes'],
      ['n2a', 'n.2', 'endnotes', 'toh81'],
      ['n2b', 'n.2', 'endnotes', 'toh82'],
      ['n3', 'n.3', 'endnotes'],
      ['n4a', 'n.4', 'endnotes', 'toh81'],
      ['n4b', 'n.4', 'endnotes', 'toh82'],
    ]);
    expect(work.movePassages(['n2b'], { uuid: 'n4a', edge: 'after' })).toBe(
      true,
    );
    expect(labelled(work)).toEqual([
      'n1=n.1',
      'n3=n.2',
      'n4a=n.3',
      'n4b=n.3',
      'n2a=n.4',
      'n2b=n.4',
    ]);
  });

  it('lands after a heading, not after the passages it heads', () => {
    const work = workOf([
      ['h1', '1', 'translationHeader'],
      ['a', '1.1'],
      ['b', '1.2'],
      ['c', '1.3'],
    ]);
    work.movePassages(['c'], { uuid: 'h1', edge: 'after' });
    expect(labelled(work)).toEqual(['h1=1', 'c=1.1', 'a=1.2', 'b=1.3']);
  });

  it('moves a passage with its children after an earlier move passed it', () => {
    const work = chapter();
    work.movePassages(['c', 'd'], { uuid: 'a', edge: 'after' });
    expect(work.movePassages(['b'], { uuid: 'a', edge: 'before' })).toBe(true);
    expect(work.spine.uuids()).toEqual(['b', 'b1', 'b2', 'a', 'c', 'd', 'n1']);
    expect(labelled(work).slice(0, 3)).toEqual([
      'b=1.1',
      'b1=1.1.1',
      'b2=1.1.2',
    ]);
  });

  it('moves a passage with its children after an unsaved delete', () => {
    const work = workOf([
      ['a', '1'],
      ['b', '2'],
      ['b1', '2.1'],
      ['c', '3'],
      ['c1', '3.1'],
      ['d', '4'],
    ]);
    work.remove(['a']);
    expect(labelled(work)).toEqual(['b=1', 'b1=1.1', 'c=2', 'c1=2.1', 'd=3']);
    expect(work.movePassages(['c'], { uuid: 'd', edge: 'after' })).toBe(true);
    expect(labelled(work)).toEqual(['b=1', 'b1=1.1', 'd=2', 'c=3', 'c1=3.1']);
  });

  it('moves a passage with its children after an unsaved split above it', () => {
    const work = workOf([
      ['a', '1'],
      ['b', '2'],
      ['c', '3'],
      ['c1', '3.1'],
      ['d', '4'],
    ]);
    expect(work.split('b', 0)).toBeTruthy();
    expect(work.moveUnit(['c'])).toEqual(['c', 'c1']);
    expect(labelled(work).slice(3)).toEqual(['c=4', 'c1=4.1', 'd=5']);
  });

  it('takes unlabelled passages between children, not after them', () => {
    const work = workOf([
      ['a', '1'],
      ['x', ''],
      ['a1', '1.1'],
      ['y', ''],
      ['b', '2'],
    ]);
    expect(work.moveUnit(['a'])).toEqual(['a', 'x', 'a1']);
  });

  it('marks the moved passages, and only them, to save', () => {
    const work = chapter();
    work.movePassages(['b'], { uuid: 'd', edge: 'after' });
    expect(work.store.dirty().sort()).toEqual(['b', 'b1', 'b2']);
  });

  it.each([
    ['a target in another tab', ['a'], 'n1'],
    ['a target inside the run', ['b'], 'b1'],
    ['passages that are not contiguous', ['a', 'c'], 'd'],
  ])('refuses %s', (_name, uuids, target) => {
    const work = chapter();
    const before = labelled(work);
    expect(work.movePassages(uuids, { uuid: target, edge: 'after' })).toBe(
      false,
    );
    expect(labelled(work)).toEqual(before);
    expect(work.store.dirty()).toEqual([]);
  });

  it('undoes and redoes a move, marking the moved passages each time', () => {
    const work = chapter();
    const before = labelled(work);
    work.movePassages(['b'], { uuid: 'd', edge: 'after' });
    const after = labelled(work);
    ['b', 'b1', 'b2'].forEach((uuid) => work.store.peek(uuid)?.markSynced());

    work.undo();
    expect(labelled(work)).toEqual(before);
    expect(work.store.dirty().sort()).toEqual(['b', 'b1', 'b2']);

    ['b', 'b1', 'b2'].forEach((uuid) => work.store.peek(uuid)?.markSynced());
    work.redo();
    expect(labelled(work)).toEqual(after);
    expect(work.store.dirty().sort()).toEqual(['b', 'b1', 'b2']);
  });
});
