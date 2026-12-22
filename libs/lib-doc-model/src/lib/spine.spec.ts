import { Spine } from './spine';
import type { SpineSeed } from './spine';

const meta = (
  uuid: string,
  label: string,
  type = 'translation',
): SpineSeed => ({ uuid, label, type });

const seeded = (count: number) => {
  const spine = new Spine('work-1');
  spine.seed(
    Array.from({ length: count }, (_, i) => meta(`p${i}`, `${i + 1}`)),
  );
  return spine;
};

describe('Spine', () => {
  it('seeds order and metadata in one pass', () => {
    const spine = seeded(3);
    expect(spine.length).toBe(3);
    expect(spine.uuids()).toEqual(['p0', 'p1', 'p2']);
    expect(spine.meta('p1')?.label).toBe('2');
  });

  it('re-seeding replaces the previous contents', () => {
    const spine = seeded(3);
    spine.seed([meta('q0', '1')]);
    expect(spine.uuids()).toEqual(['q0']);
    expect(spine.meta('p0')).toBeNull();
  });

  it('derives panel and tab from the passage type', () => {
    const spine = new Spine('work-1');
    spine.seed([
      meta('a', '1', 'introduction'),
      meta('b', '2', 'translation'),
      meta('c', '3', 'endnotes'),
      meta('d', '4', 'translationHeader'),
    ]);
    expect(spine.meta('a')).toMatchObject({ panel: 'main', tab: 'front' });
    expect(spine.meta('b')).toMatchObject({
      panel: 'main',
      tab: 'translation',
    });
    expect(spine.meta('c')).toMatchObject({ panel: 'right', tab: 'endnotes' });
    // A header is folded into the section it introduces.
    expect(spine.meta('d')).toMatchObject({
      panel: 'main',
      tab: 'translation',
    });
    expect(spine.tab('front').map((e) => e.uuid)).toEqual(['a']);
  });

  it('re-derives placement when a type changes', () => {
    const spine = seeded(1);
    spine.setType('p0', 'endnotes');
    expect(spine.meta('p0')).toMatchObject({
      panel: 'right',
      tab: 'endnotes',
    });
  });

  describe('the back panel holds more than endnotes', () => {
    // The right panel has an Abbr tab and a Notes tab, fetched as two separate
    // `type` queries. A grouping that cannot tell them apart makes one of them
    // unreachable from the spine — which a three-way front/body/back split did.
    const backPanelSpine = () => {
      const spine = new Spine('work-1');
      spine.seed([
        meta('body-1', '1', 'translation'),
        meta('abbr-h', '2', 'abbreviationsHeader'),
        meta('abbr-1', '3', 'abbreviations'),
        meta('abbr-2', '4', 'abbreviations'),
        meta('notes-h', '5', 'endnotesHeader'),
        meta('notes-1', '6', 'endnotes'),
      ]);
      return spine;
    };

    it('gives abbreviations and endnotes distinct tabs in the same panel', () => {
      const spine = backPanelSpine();
      expect(spine.meta('abbr-1')).toMatchObject({
        panel: 'right',
        tab: 'abbreviations',
      });
      expect(spine.meta('notes-1')).toMatchObject({
        panel: 'right',
        tab: 'endnotes',
      });
    });

    it('separates the two tabs', () => {
      const spine = backPanelSpine();
      expect(spine.tab('abbreviations').map((e) => e.uuid)).toEqual([
        'abbr-h',
        'abbr-1',
        'abbr-2',
      ]);
      expect(spine.tab('endnotes').map((e) => e.uuid)).toEqual([
        'notes-h',
        'notes-1',
      ]);
    });

    it('groups the whole panel when asked for the column', () => {
      expect(
        backPanelSpine()
          .panel('right')
          .map((e) => e.uuid),
      ).toEqual(['abbr-h', 'abbr-1', 'abbr-2', 'notes-h', 'notes-1']);
    });

    it('a tab includes its section header; a type does not', () => {
      const spine = backPanelSpine();
      expect(spine.tab('abbreviations')).toHaveLength(3);
      expect(spine.ofType('abbreviations').map((e) => e.uuid)).toEqual([
        'abbr-1',
        'abbr-2',
      ]);
    });
  });

  describe('windowing', () => {
    it('clamps a window to the spine', () => {
      const spine = seeded(5);
      expect(spine.window(0, 2)).toEqual({ start: 0, end: 3 });
      expect(spine.window(4, 2)).toEqual({ start: 2, end: 5 });
      expect(spine.window(2, 100)).toEqual({ start: 0, end: 5 });
    });

    it('slices without loading anything', () => {
      const spine = seeded(1000);
      const slice = spine.slice({ start: 500, end: 503 });
      expect(slice.map((entry) => entry.uuid)).toEqual([
        'p500',
        'p501',
        'p502',
      ]);
      expect(slice[0].index).toBe(500);
    });

    it('clamps an out-of-range slice rather than throwing', () => {
      const spine = seeded(3);
      expect(spine.slice({ start: -5, end: 99 })).toHaveLength(3);
      expect(spine.slice({ start: 10, end: 20 })).toHaveLength(0);
    });
  });

  describe('insert', () => {
    it('inserts at a position and renumbers below it', () => {
      const spine = seeded(4);
      const { entry, labelChanges } = spine.insert(meta('new', '2'), 1);
      expect(entry.index).toBe(1);
      expect(spine.uuids()).toEqual(['p0', 'new', 'p1', 'p2', 'p3']);
      expect(spine.entries().map((e) => e.label)).toEqual([
        '1',
        '2',
        '3',
        '4',
        '5',
      ]);
      expect(labelChanges).toEqual([
        { uuid: 'p1', from: '2', to: '3' },
        { uuid: 'p2', from: '3', to: '4' },
        { uuid: 'p3', from: '4', to: '5' },
      ]);
    });

    it('appends when the index is past the end', () => {
      const spine = seeded(2);
      expect(spine.insert(meta('new', '3'), 99).entry.index).toBe(2);
    });

    it('does not renumber when told not to', () => {
      const spine = seeded(3);
      const { labelChanges } = spine.insert(meta('new', '2'), 1, {
        renumber: false,
      });
      expect(labelChanges).toEqual([]);
      expect(spine.meta('p1')?.label).toBe('2');
    });
  });

  describe('remove', () => {
    it('removes a contiguous run in one transaction and renumbers', () => {
      const spine = seeded(5);
      spine.remove(['p1', 'p2']);
      expect(spine.uuids()).toEqual(['p0', 'p3', 'p4']);
      expect(spine.entries().map((e) => e.label)).toEqual(['1', '2', '3']);
      expect(spine.meta('p1')).toBeNull();
    });

    it('ignores uuids it does not hold', () => {
      const spine = seeded(2);
      spine.remove(['nope']);
      expect(spine.length).toBe(2);
    });
  });

  describe('move', () => {
    it('moves a passage and reports where it went', () => {
      const spine = seeded(4);
      const result = spine.move('p3', 0);
      expect(result).toMatchObject({ moved: true, from: 3, to: 0 });
      expect(spine.uuids()).toEqual(['p3', 'p0', 'p1', 'p2']);
    });

    it('reports failure for an unknown passage', () => {
      expect(seeded(2).move('nope', 0).moved).toBe(false);
    });

    it('is a no-op when the position does not change', () => {
      const spine = seeded(3);
      expect(spine.move('p1', 1)).toMatchObject({
        moved: true,
        from: 1,
        to: 1,
      });
      expect(spine.uuids()).toEqual(['p0', 'p1', 'p2']);
    });
  });

  describe('renumberFrom', () => {
    it('rewrites only the labels that moved', () => {
      const spine = new Spine('work-1');
      spine.seed([meta('a', '1'), meta('b', '1'), meta('c', '3')]);
      expect(spine.renumberFrom(0)).toEqual([
        { uuid: 'b', from: '1', to: '2' },
      ]);
      expect(spine.meta('c')?.label).toBe('3');
    });

    it('touches no passage document', () => {
      // The point of the spine: renumbering a thousand-passage work reads and
      // writes strings only.
      const spine = seeded(1000);
      spine.insert(meta('new', '1'), 0);
      expect(spine.meta('p999')?.label).toBe('1001');
    });
  });

  it('applyLabelChanges writes exact labels without renumbering', () => {
    const spine = seeded(3);
    spine.applyLabelChanges(
      [
        { uuid: 'p1', from: '', to: '7' },
        { uuid: 'p2', from: '', to: '9' },
      ],
      'to',
    );
    expect(spine.entries().map((e) => e.label)).toEqual(['1', '7', '9']);
  });

  it('derives sort from position when no sort is stored', () => {
    const spine = seeded(3);
    spine.move('p2', 0);
    expect(spine.sortOf('p2')).toBe(0);
    expect(spine.sortOf('p0')).toBe(1);
  });

  describe('stored sort', () => {
    // Part of a work, as a stack holds it: sparse sorts that do not start at
    // zero, because the front matter sits before them.
    const partial = () => {
      const spine = new Spine('work-1');
      spine.seed([
        { ...meta('h', ''), sort: 165 },
        { ...meta('a', '1.1'), sort: 169 },
        { ...meta('b', '1.2'), sort: 170 },
        { ...meta('c', '1.3'), sort: 176 },
      ]);
      return spine;
    };

    it('keeps a saved passage’s stored sort, not its position', () => {
      const spine = partial();
      expect(['h', 'a', 'b', 'c'].map((uuid) => spine.sortOf(uuid))).toEqual([
        165, 169, 170, 176,
      ]);
    });

    it('places new passages after the nearest saved one before them', () => {
      const spine = partial();
      spine.insert(meta('n1', '1.3'), 3);
      spine.insert(meta('n2', '1.4'), 4);
      expect(spine.sortOf('n1')).toBe(171);
      expect(spine.sortOf('n2')).toBe(172);
      expect(spine.meta('n1')?.sort).toBeUndefined();
    });

    it('takes the next saved sort for a new passage with none before it', () => {
      const spine = partial();
      spine.insert(meta('n', ''), 0);
      expect(spine.sortOf('n')).toBe(165);
    });

    it('tracks saved passages deleted since the last save', () => {
      const spine = partial();
      spine.insert(meta('new', '1.2'), 2);
      spine.remove(['b', 'new'], { deleted: true });
      // `new` was never saved, so there is nothing to delete.
      expect(spine.removedSinceSave()).toEqual(['b']);

      spine.settleSave({ deleted: ['b'], created: [] });
      expect(spine.removedSinceSave()).toEqual([]);
    });

    // Unloading a window to follow a deep link queued every passage in it
    // for deletion.
    it('does not track a removal that only unloads a passage', () => {
      const spine = partial();
      spine.remove(['a', 'b']);
      expect(spine.removedSinceSave()).toEqual([]);
    });

    // Undo after the save deleted it: the server no longer has the row.
    it('makes a passage the server deleted new again when put back', () => {
      const spine = partial();
      const removed = spine.meta('b');
      spine.remove(['b'], { deleted: true });
      spine.settleSave({ deleted: ['b'], created: [] });

      spine.insert(removed as SpineSeed, 2, { renumber: false });
      expect(spine.meta('b')?.sort).toBeUndefined();
      expect(spine.restoredSinceSave()).toEqual(['b']);

      spine.settleSave({ deleted: [], created: ['b'] });
      expect(spine.restoredSinceSave()).toEqual([]);
    });

    it('reconciles what changed while a save was running', () => {
      const spine = partial();
      // `b` was sent as a delete, then put back before the save returned.
      spine.remove(['b'], { deleted: true });
      spine.insert({ ...meta('b', '1.2'), sort: 170 }, 2, { renumber: false });
      // `gone` was sent as new, then deleted before the save returned.
      spine.settleSave({ deleted: ['b'], created: ['gone'] });

      expect(spine.meta('b')?.sort).toBeUndefined();
      expect(spine.restoredSinceSave()).toEqual(['b']);
      expect(spine.removedSinceSave()).toEqual(['gone']);
    });

    it('stops tracking a removed passage that is put back', () => {
      const spine = partial();
      const removed = spine.meta('b');
      spine.remove(['b'], { deleted: true });
      spine.insert(removed as SpineSeed, 2, { renumber: false });
      expect(spine.removedSinceSave()).toEqual([]);
    });

    it('adopts sorts read back from the server', () => {
      const spine = partial();
      spine.insert(meta('n', '1.2'), 2);
      spine.adoptSorts(
        new Map([
          ['n', 170],
          ['b', 171],
          ['not-held', 999],
        ]),
      );

      expect(
        ['h', 'a', 'n', 'b', 'c'].map((uuid) => spine.meta(uuid)?.sort),
      ).toEqual([165, 169, 170, 171, 176]);
      expect(spine.meta('not-held')).toBeNull();
    });
  });

  it('notifies observers of order and label changes', () => {
    const spine = seeded(2);
    const listener = jest.fn();
    const stop = spine.observe(listener);

    spine.insert(meta('new', '3'), 2);
    expect(listener).toHaveBeenCalled();

    listener.mockClear();
    spine.setLabel('p0', '9');
    expect(listener).toHaveBeenCalled();

    stop();
    listener.mockClear();
    spine.remove(['p0']);
    expect(listener).not.toHaveBeenCalled();
  });
});

describe('Spine renumbering at the head of a run', () => {
  // A removal or a move puts a different passage at the anchor position,
  // carrying the label it held elsewhere. Renumbering from that stale label
  // gets the whole run consistently wrong.
  it('renumbers after deleting the first passage', () => {
    const spine = seeded(4);
    spine.remove(['p0']);
    expect(spine.entries().map((e) => e.label)).toEqual(['1', '2', '3']);
  });

  it('renumbers after moving a passage to the head', () => {
    const spine = seeded(4);
    spine.move('p3', 0);
    expect(spine.uuids()).toEqual(['p3', 'p0', 'p1', 'p2']);
    expect(spine.entries().map((e) => e.label)).toEqual(['1', '2', '3', '4']);
  });

  it('renumbers after moving the first passage down', () => {
    const spine = seeded(4);
    spine.move('p0', 2);
    expect(spine.uuids()).toEqual(['p1', 'p2', 'p0', 'p3']);
    expect(spine.entries().map((e) => e.label)).toEqual(['1', '2', '3', '4']);
  });

  it('renumbers after a move in the middle of the run', () => {
    const spine = seeded(4);
    spine.move('p1', 2);
    expect(spine.uuids()).toEqual(['p0', 'p2', 'p1', 'p3']);
    expect(spine.entries().map((e) => e.label)).toEqual(['1', '2', '3', '4']);
  });

  it('reports the forced anchor label as a change, so undo can restore it', () => {
    const spine = seeded(3);
    const changes = spine.remove(['p0']);
    expect(changes).toContainEqual({ uuid: 'p1', from: '2', to: '1' });
  });
});
