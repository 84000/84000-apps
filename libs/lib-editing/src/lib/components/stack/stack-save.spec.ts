import { Schema } from '@tiptap/pm/model';
import { EditorState, Selection } from '@tiptap/pm/state';
import {
  annotationsFromDTO,
  passageFromDTO,
  type PassageDTO,
} from '@eightyfourthousand/data-access';
import { PassageLoader, WorkDocument } from '@eightyfourthousand/lib-doc-model';

import {
  applyServerPassages,
  dirtyPassages,
  hasUnsavedStackChanges,
  saveStackWork,
  trackEdits,
} from './stack-save';
import { secondEnterSplit } from './BoundaryKeymap';
import { createStackWorkDocument } from './stack-work';
import { stackSeedFromPassage } from './types';

// See PassageStackController.spec.ts — building the stack schema reaches
// `data-access/ssr` through two client barrels that leak it.
jest.mock('next/server', () => ({
  NextRequest: class {},
  NextResponse: class {},
}));
jest.mock('resend', () => ({ Resend: class {} }));

// Only the server calls are stubbed: `Spine` reads `panelAndTabForContentType`
// from this module, so replacing the whole of it breaks seeding.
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

/** A work of three passages, none of them edited yet. */
const build = () => {
  const work = new WorkDocument({ workUuid: 'w1', schema });
  work.seedSpine([
    { uuid: 'p0', label: '1', type: 'translation' },
    { uuid: 'p1', label: '2', type: 'translation' },
    { uuid: 'p2', label: '3', type: 'translation' },
  ]);
  ['p0', 'p1', 'p2'].forEach((uuid, i) =>
    work.store.create(uuid, [para(`text ${i}`)]),
  );
  ['p0', 'p1', 'p2'].forEach((uuid) => work.store.peek(uuid)?.markSynced());
  return work;
};

/** Edit a passage, so its own document reports itself dirty. */
const edit = (work: WorkDocument, uuid: string, text: string) =>
  work.store
    .ensure(uuid)
    .replaceContent({ type: 'doc', content: [para(text)] });

describe('dirtyPassages', () => {
  beforeEach(() => dataAccess.savePassagesWithDeletions.mockReset());

  // The point of the per-passage model: a save costs the number of edits, not
  // the size of the work.
  it('materializes only the passages that were edited', () => {
    const work = build();
    edit(work, 'p1', 'changed');

    expect(dirtyPassages(work).map((passage) => passage.uuid)).toEqual(['p1']);
  });

  it('sends a type change with the label it had', () => {
    const work = build();
    const label = work.spine.meta('p1')?.label;
    work.setType('p1', 'colophon');

    expect(dirtyPassages(work)).toEqual([
      expect.objectContaining({ uuid: 'p1', type: 'colophon', label }),
    ]);
  });

  // toh251 1.2 as seeded: a comment over the second half of a glossary
  // instance renders the instance as two segments sharing its uuid. Exported
  // as-is that is two rows with one primary key, and Postgres rejects the
  // whole annotation write.
  it('exports a split annotation as contiguous rows with distinct uuids', () => {
    const text = 'residing in Jeta’s Grove, Anāthapiṇḍada’s park, together';
    const start = text.indexOf('Jeta');
    const split = text.indexOf('Anātha');
    const end = text.indexOf(', together');
    const dto: PassageDTO = {
      uuid: 'p1',
      work_uuid: 'w1',
      sort: 1,
      type: 'translation',
      label: '1.2',
      xmlId: 'x',
      parent: 'y',
      content: text,
      annotations: [
        {
          uuid: 'glossary-1',
          passage_uuid: 'p1',
          type: 'glossary-instance',
          start,
          end,
          content: [{ uuid: 'term-1' }, { authority: 'authority-1' }],
        },
        {
          uuid: 'comment-1',
          passage_uuid: 'p1',
          type: 'comment',
          start: split,
          end,
          content: [{ uuid: 'thread-1' }],
        },
      ],
    };
    const seed = stackSeedFromPassage(
      passageFromDTO(
        dto,
        annotationsFromDTO(dto.annotations ?? [], text.length),
      ),
    );
    const work = createStackWorkDocument({ workUuid: 'w1' });
    work.seedSpine([seed.meta]);
    work.store.create('p1', seed.content);
    // An edit that leaves the marks in place: type at the end of the passage.
    const edited = JSON.parse(JSON.stringify(seed.content));
    edited[0].content.push({ type: 'text', text: ' edited' });
    work.store.ensure('p1').replaceContent({ type: 'doc', content: edited });

    const [passage] = dirtyPassages(work);
    const uuids = passage.annotations.map((a) => a.uuid);
    expect(new Set(uuids).size).toBe(uuids.length);

    const glossary = passage.annotations
      .filter((a) => a.type === 'glossaryInstance')
      .sort((a, b) => a.start - b.start);
    expect(glossary.map((a) => [a.start, a.end])).toEqual([
      [start, split],
      [split, end],
    ]);
    expect(glossary[0].uuid).toBe('glossary-1');

    // Written back, so the next save sends the same rows.
    const again = dirtyPassages(work)[0].annotations.map((a) => a.uuid);
    expect(again.sort()).toEqual([...uuids].sort());
  });

  it('saves an abbreviation entry with its key and explanation, unlabelled', () => {
    const text = 'DN Dīrhanikāya. The Pāli Text Society edition.';
    const dto: PassageDTO = {
      uuid: 'ab-1',
      work_uuid: 'w1',
      type: 'abbreviations',
      label: '',
      sort: 4120,
      content: text,
      annotations: [
        {
          uuid: 'key-1',
          passage_uuid: 'ab-1',
          type: 'abbreviation',
          start: 0,
          end: 3,
          content: [{ uuid: 'ab-1' }],
        },
        {
          uuid: 'explanation-1',
          passage_uuid: 'ab-1',
          type: 'has-abbreviation',
          start: 3,
          end: text.length,
          content: [{ uuid: 'ab-1' }],
        },
      ],
    };
    const seed = stackSeedFromPassage(
      passageFromDTO(
        dto,
        annotationsFromDTO(dto.annotations ?? [], text.length),
      ),
    );
    const work = createStackWorkDocument({ workUuid: 'w1' });
    work.seedSpine([seed.meta]);
    work.store.create('ab-1', seed.content);
    // Type at the end of the explanation.
    const edited = JSON.parse(JSON.stringify(seed.content));
    edited[0].content[1].content[0].text += ' Edited.';
    work.store.ensure('ab-1').replaceContent({ type: 'doc', content: edited });

    const [passage] = dirtyPassages(work);
    expect(passage).toMatchObject({ type: 'abbreviations', label: '' });
    expect(passage.content).toBe(`${text} Edited.`);
    const spans = Object.fromEntries(
      passage.annotations.map((a) => [a.type, [a.start, a.end]]),
    );
    expect(spans).toEqual({
      abbreviation: [0, 3],
      hasAbbreviation: [3, text.length + ' Edited.'.length],
    });
    // Both point at the entry they belong to, as production's rows do.
    expect(
      passage.annotations.map(
        (a) => (a as { abbreviation?: string }).abbreviation,
      ),
    ).toEqual(['ab-1', 'ab-1']);
  });

  // DEV-842 (ED-STR-02): two Enters at the end of a verse leave the line
  // group and start a new passage, which the save then sends.
  it('saves a passage started by a second Enter at the end of a line group', () => {
    const work = createStackWorkDocument({ workUuid: 'w1' });
    work.seedSpine([{ uuid: 'p1', label: '1.2', type: 'translation' }]);
    const line = (uuid: string, text: string) => ({
      type: 'line',
      attrs: { uuid },
      content: [{ type: 'text', text }],
    });
    work.store.create('p1', [
      {
        type: 'lineGroup',
        attrs: { uuid: 'group-1' },
        content: [line('line-1', 'First line,'), line('line-2', 'second.')],
      },
    ]);
    const verse = work.store.ensure('p1');

    // The first Enter, as the editor makes it: an empty line in the group.
    const schema = verse.toNode().type.schema;
    let state = EditorState.create({ doc: verse.toNode() });
    state = state.apply(
      state.tr.insert(
        state.doc.child(0).nodeSize - 1,
        schema.nodes.line.create(),
      ),
    );
    state = state.apply(state.tr.setSelection(Selection.atEnd(state.doc)));

    // The second, through the keymap's edit and the controller's split.
    const split = secondEnterSplit(state);
    if (!split) throw new Error('expected the second Enter to split');
    if (split.tr) state = state.apply(split.tr);
    verse.replaceContent(state.doc.toJSON());
    const added = work.split('p1', split.at);
    if (!added) throw new Error('expected a new passage');
    const tail = work.store.ensure(added.uuid);
    // Typing into the block the split put there. The uuid is what the
    // editor's EnsureUniqueUuids gives a new block.
    const typed = EditorState.create({ doc: tail.toNode() });
    expect(typed.doc.child(0).type.name).toBe('paragraph');
    tail.replaceContent(
      typed
        .apply(
          typed.tr
            .setNodeAttribute(0, 'uuid', 'para-new')
            .insertText('After the verse.', 1),
        )
        .doc.toJSON(),
    );

    const saved = dirtyPassages(work);
    expect(saved.map((passage) => passage.uuid)).toEqual(['p1', added.uuid]);
    const [head, made] = saved;
    expect(head.content).toBe('First line,second.');
    // No trailing empty line left behind in the verse.
    expect(head.annotations.filter((a) => a.type === 'line')).toHaveLength(2);
    expect(made.content).toBe('After the verse.');
    expect(made.label).toBe('1.3');
    expect(made.annotations.map((a) => a.type)).toEqual(['paragraph']);
  });

  it('takes identity from the spine and sort from position', () => {
    const work = build();
    edit(work, 'p2', 'changed');

    const [passage] = dirtyPassages(work);
    expect(passage.label).toBe('3');
    expect(passage.sort).toBe(work.spine.sortOf('p2'));
  });
});

describe('hasUnsavedStackChanges', () => {
  it('is set by an edit or a removal of a saved passage', () => {
    const work = new WorkDocument({ workUuid: 'w1', schema });
    work.seedSpine([
      { uuid: 'a', label: '1', type: 'translation', sort: 1 },
      { uuid: 'b', label: '2', type: 'translation', sort: 2 },
    ]);
    ['a', 'b'].forEach((uuid) => {
      work.store.create(uuid, [para(uuid)]);
      work.store.peek(uuid)?.markSynced();
    });
    expect(hasUnsavedStackChanges(work)).toBe(false);

    work.remove(['b']);
    expect(hasUnsavedStackChanges(work)).toBe(true);
    work.undo();
    expect(hasUnsavedStackChanges(work)).toBe(false);

    edit(work, 'a', 'changed');
    expect(hasUnsavedStackChanges(work)).toBe(true);
  });
});

describe('saveStackWork after an undo to a released passage', () => {
  beforeEach(() => {
    dataAccess.savePassagesWithDeletions.mockReset();
    dataAccess.getPassageSorts.mockReset();
    dataAccess.savePassagesWithDeletions.mockResolvedValue({ success: true });
  });

  /** `build`'s work, with a loader serving each passage's text. */
  const loadable = (serves: (uuid: string) => boolean = () => true) => {
    const work = new WorkDocument({
      workUuid: 'w1',
      schema,
      loader: new PassageLoader({
        sources: [
          {
            name: 'test',
            loadPassages: async (_work, uuids) =>
              uuids
                .filter(serves)
                .map((uuid) => ({ uuid, content: [para(`${uuid} text`)] })),
          },
        ],
      }),
    });
    work.seedSpine([
      { uuid: 'p0', label: '1', type: 'translation' },
      { uuid: 'p1', label: '2', type: 'translation' },
    ]);
    ['p0', 'p1'].forEach((uuid) =>
      work.store.create(uuid, [para(`${uuid} text`)]),
    );
    return work;
  };

  // Saved, then scrolled out of memory, then undone: the undo has no
  // document to mark, and used to be left out of the next save.
  it.each([
    ['type', (work: WorkDocument) => work.setType('p1', 'colophon')],
    ['label', (work: WorkDocument) => work.setLabel('p1', '2a')],
  ])('saves an undone %s change', async (_, change) => {
    const work = loadable();
    change(work);
    work.store.peek('p1')?.markSynced();
    expect(work.store.release('p1')).toBe(true);

    work.undo();
    expect(hasUnsavedStackChanges(work)).toBe(true);
    await saveStackWork(work);

    const sent = dataAccess.savePassagesWithDeletions.mock.calls[0][0]
      .passages as { uuid: string; type: string; label: string }[];
    expect(sent).toEqual([
      expect.objectContaining({
        uuid: 'p1',
        type: 'translation',
        label: '2',
        content: 'p1 text',
      }),
    ]);
    expect(hasUnsavedStackChanges(work)).toBe(false);
  });

  it('fails rather than reports nothing when the passage cannot be loaded', async () => {
    const work = loadable((uuid) => uuid !== 'p1');
    work.setType('p1', 'colophon');
    work.store.peek('p1')?.markSynced();
    work.store.release('p1');
    work.undo();

    expect((await saveStackWork(work)).outcome).toBe('failed');
    expect(dataAccess.savePassagesWithDeletions).not.toHaveBeenCalled();
    expect(hasUnsavedStackChanges(work)).toBe(true);
  });
});

describe('saveStackWork', () => {
  beforeEach(() => {
    dataAccess.savePassagesWithDeletions.mockReset();
    dataAccess.getPassageSorts.mockReset();
  });

  it('writes nothing when nothing was edited', async () => {
    await saveStackWork(build());
    expect(dataAccess.savePassagesWithDeletions).not.toHaveBeenCalled();
  });

  it('marks a passage synced once the server has it', async () => {
    const work = build();
    edit(work, 'p0', 'changed');
    dataAccess.savePassagesWithDeletions.mockResolvedValue({ success: true });

    expect((await saveStackWork(work)).outcome).toBe('saved');
    expect(work.store.dirty()).toEqual([]);
  });

  // The spine holds part of a work, so position is not a row's sort: saving
  // 1.2 wrote sort 1, and it jumped ahead of the front matter.
  it('sends stored sorts, and reads back the sorts a save shifted', async () => {
    const work = new WorkDocument({ workUuid: 'w1', schema });
    work.seedSpine([
      { uuid: 'a', label: '1.1', type: 'translation', sort: 169 },
      { uuid: 'b', label: '1.2', type: 'translation', sort: 170 },
      { uuid: 'c', label: '1.3', type: 'translation', sort: 171 },
    ]);
    ['a', 'b', 'c'].forEach((uuid) => {
      work.store.create(uuid, [para(uuid)]);
      work.store.peek(uuid)?.markSynced();
    });
    edit(work, 'b', 'changed');
    const created = work.split('a', 1)?.uuid ?? '';
    dataAccess.savePassagesWithDeletions.mockResolvedValue({ success: true });
    // What the server holds after shifting 170–171 up and inserting.
    dataAccess.getPassageSorts.mockResolvedValue(
      new Map([
        [created, 170],
        ['b', 171],
        ['c', 172],
      ]),
    );

    await saveStackWork(work);

    const sent = dataAccess.savePassagesWithDeletions.mock.calls[0][0]
      .passages as { uuid: string; sort: number }[];
    const sortOf = (uuid: string) => sent.find((p) => p.uuid === uuid)?.sort;
    expect(sortOf('b')).toBe(170);
    expect(sortOf(created)).toBe(170);

    // Everything from the new passage's sort on, held or not in the payload.
    const { uuids } = dataAccess.getPassageSorts.mock.calls[0][0];
    expect([...uuids].sort()).toEqual([created, 'b', 'c'].sort());
    expect(
      ['a', created, 'b', 'c'].map((uuid) => work.spine.meta(uuid)?.sort),
    ).toEqual([169, 170, 171, 172]);
  });

  it('adopts the sorts the save returns for the rows it wrote', async () => {
    const work = new WorkDocument({ workUuid: 'w1', schema });
    work.seedSpine([{ uuid: 'a', label: '1', type: 'translation', sort: 4 }]);
    work.store.create('a', [para('a')]);
    work.store.peek('a')?.markSynced();
    edit(work, 'a', 'changed');
    dataAccess.savePassagesWithDeletions.mockResolvedValue({
      success: true,
      passages: [{ uuid: 'a', sort: 5 }],
    });

    await saveStackWork(work);

    expect(work.spine.meta('a')?.sort).toBe(5);
  });

  // Stale sorts would be written by the next save, tying passages.
  it('retries a failed read-back before the next save', async () => {
    const work = new WorkDocument({ workUuid: 'w1', schema });
    work.seedSpine([
      { uuid: 'p', label: '1', type: 'translation', sort: 170 },
      { uuid: 'q', label: '2', type: 'translation', sort: 171 },
    ]);
    ['p', 'q'].forEach((uuid) => {
      work.store.create(uuid, [para(uuid)]);
      work.store.peek(uuid)?.markSynced();
    });
    work.split('p', 1);
    dataAccess.savePassagesWithDeletions.mockResolvedValue({ success: true });
    dataAccess.getPassageSorts.mockResolvedValueOnce(null);
    await saveStackWork(work);

    // The server moved q to 172; the read-back that would have said so failed.
    edit(work, 'q', 'changed');
    dataAccess.getPassageSorts.mockResolvedValueOnce(new Map([['q', 172]]));
    await saveStackWork(work);

    const sent = dataAccess.savePassagesWithDeletions.mock.calls[1][0]
      .passages as { uuid: string; sort: number }[];
    expect(sent.find((p) => p.uuid === 'q')?.sort).toBe(172);
  });

  it('does not save while stale sorts cannot be refreshed', async () => {
    const work = new WorkDocument({ workUuid: 'w1', schema });
    work.seedSpine([
      { uuid: 'p', label: '1', type: 'translation', sort: 170 },
      { uuid: 'q', label: '2', type: 'translation', sort: 171 },
    ]);
    ['p', 'q'].forEach((uuid) => {
      work.store.create(uuid, [para(uuid)]);
      work.store.peek(uuid)?.markSynced();
    });
    work.split('p', 1);
    dataAccess.savePassagesWithDeletions.mockResolvedValue({ success: true });
    dataAccess.getPassageSorts.mockResolvedValue(null);
    await saveStackWork(work);

    edit(work, 'q', 'changed');
    expect((await saveStackWork(work)).outcome).toBe('failed');
    expect(dataAccess.savePassagesWithDeletions).toHaveBeenCalledTimes(1);
    expect(work.store.dirty()).toContain('q');
  });

  it('sends the saved passage each new one sits next to, within its tab', async () => {
    const work = new WorkDocument({ workUuid: 'w1', schema });
    work.seedSpine([
      { uuid: 'body', label: '1', type: 'translation', sort: 170 },
      { uuid: 'note', label: 'n.1', type: 'endnotes', sort: 300 },
    ]);
    ['body', 'note'].forEach((uuid) => {
      work.store.create(uuid, [para(uuid)]);
      work.store.peek(uuid)?.markSynced();
    });
    // Two consecutive splits of the body passage.
    const n1 = work.split('body', 1)?.uuid ?? '';
    const n2 = work.split(n1, 1)?.uuid ?? '';
    // A new first endnote: the entry before it is the body's, another tab, so
    // it is placed by the endnote after it.
    const first = work.insert(
      { type: 'endnotes', label: 'n.1', content: [para('first')] },
      work.spine.indexOf('note'),
    ).uuid;
    dataAccess.savePassagesWithDeletions.mockResolvedValue({ success: true });
    dataAccess.getPassageSorts.mockResolvedValue(new Map());

    await saveStackWork(work);

    const call = dataAccess.savePassagesWithDeletions.mock.calls[0][0];
    expect(call.anchors).toEqual({
      [n1]: { after: 'body' },
      [n2]: { after: 'body' },
      [first]: { before: 'note' },
    });
    // In reading order, which orders new passages that share an anchor.
    expect(call.passages.map((p: { uuid: string }) => p.uuid)).toEqual([
      'body',
      n1,
      n2,
      first,
    ]);
  });

  it('saves a front matter edit as front matter, placed within its tab', async () => {
    const work = new WorkDocument({ workUuid: 'w1', schema });
    work.seedSpine([
      { uuid: 'head', label: 's', type: 'summaryHeader', sort: 10 },
      { uuid: 'sum', label: 's.1', type: 'summary', sort: 11 },
      { uuid: 'body', label: '1.1', type: 'translation', sort: 170 },
    ]);
    ['head', 'sum', 'body'].forEach((uuid) => {
      work.store.create(uuid, [para(uuid)]);
      work.store.peek(uuid)?.markSynced();
    });
    edit(work, 'head', 'Summary');
    const split = work.split('sum', 1)?.uuid ?? '';
    dataAccess.savePassagesWithDeletions.mockResolvedValue({ success: true });
    dataAccess.getPassageSorts.mockResolvedValue(new Map());

    await saveStackWork(work);

    const call = dataAccess.savePassagesWithDeletions.mock.calls[0][0];
    const sent = Object.fromEntries(
      call.passages.map(
        (p: { uuid: string; type: string; label: string; sort: number }) => [
          p.uuid,
          { type: p.type, label: p.label, sort: p.sort },
        ],
      ),
    );
    expect(sent['head']).toEqual({
      type: 'summaryHeader',
      label: 's',
      sort: 10,
    });
    expect(sent['sum']).toMatchObject({ type: 'summary', sort: 11 });
    expect(sent[split]).toMatchObject({ type: 'summary' });
    // Next to the front passage it was split from, not the body after it.
    expect(call.anchors).toEqual({ [split]: { after: 'sum' } });
  });

  // A spine loads its tabs in turn, so a lower-sorted tab can follow a
  // higher one. A new first passage there takes its own sort from the tab
  // before it, above where its anchor puts it, and reading back only from
  // that sort left the passages the save shifted with stale sorts.
  it('reads sorts back from where the anchor put a new passage', async () => {
    const work = new WorkDocument({ workUuid: 'w1', schema });
    work.seedSpine([
      { uuid: 'note', label: 'n.1', type: 'endnotes', sort: 300 },
      { uuid: 'body', label: '1', type: 'translation', sort: 170 },
      { uuid: 'next', label: '2', type: 'translation', sort: 171 },
    ]);
    ['note', 'body', 'next'].forEach((uuid) => {
      work.store.create(uuid, [para(uuid)]);
      work.store.peek(uuid)?.markSynced();
    });
    const first = work.insert(
      { type: 'translation', label: '1', content: [para('first')] },
      work.spine.indexOf('body'),
    ).uuid;
    expect(work.spine.sortOf(first)).toBeGreaterThan(170);
    dataAccess.savePassagesWithDeletions.mockResolvedValue({
      success: true,
      passages: [{ uuid: first, sort: 170 }],
    });
    dataAccess.getPassageSorts.mockResolvedValue(
      new Map([
        ['body', 171],
        ['next', 172],
      ]),
    );

    await saveStackWork(work);

    expect(
      dataAccess.savePassagesWithDeletions.mock.calls[0][0].anchors,
    ).toEqual({ [first]: { before: 'body' } });
    const { uuids } = dataAccess.getPassageSorts.mock.calls[0][0];
    expect(uuids).toEqual(expect.arrayContaining(['body', 'next']));
    expect(work.spine.meta('body')?.sort).toBe(171);
    expect(work.spine.meta('next')?.sort).toBe(172);
  });

  // The rows may have been placed before a later step failed; a retry must
  // not send the sort the client guessed over the one the server chose.
  it('reads sorts back after a failed save that created passages', async () => {
    const work = new WorkDocument({ workUuid: 'w1', schema });
    work.seedSpine([
      { uuid: 'p', label: '1', type: 'translation', sort: 170 },
      { uuid: 'q', label: '2', type: 'translation', sort: 171 },
    ]);
    ['p', 'q'].forEach((uuid) => {
      work.store.create(uuid, [para(uuid)]);
      work.store.peek(uuid)?.markSynced();
    });
    const n = work.split('p', 1)?.uuid ?? '';
    dataAccess.savePassagesWithDeletions.mockResolvedValue({ success: false });
    dataAccess.getPassageSorts.mockResolvedValue(
      new Map([
        [n, 171],
        ['q', 172],
      ]),
    );

    await saveStackWork(work);

    expect(work.spine.meta(n)?.sort).toBe(171);
    expect(work.spine.meta('q')?.sort).toBe(172);
  });

  it('reads no sorts back when a save created no passages', async () => {
    const work = new WorkDocument({ workUuid: 'w1', schema });
    work.seedSpine([{ uuid: 'a', label: '1', type: 'translation', sort: 4 }]);
    work.store.create('a', [para('a')]);
    work.store.peek('a')?.markSynced();
    edit(work, 'a', 'changed');
    dataAccess.savePassagesWithDeletions.mockResolvedValue({ success: true });

    await saveStackWork(work);

    expect(dataAccess.getPassageSorts).not.toHaveBeenCalled();
  });

  // An edit typed while the request was in flight is not in the payload.
  it('leaves a passage dirty when it changed during the save', async () => {
    const work = build();
    edit(work, 'p0', 'sent');
    dataAccess.savePassagesWithDeletions.mockImplementation(async () => {
      edit(work, 'p0', 'typed during the save');
      return { success: true };
    });

    expect((await saveStackWork(work)).outcome).toBe('saved');
    expect(work.store.dirty()).toEqual(['p0']);
  });

  // The label goes with the passage, so a rename sent after it is still owed.
  it('leaves a passage dirty when it was renamed during the save', async () => {
    const work = build();
    edit(work, 'p1', 'sent');
    dataAccess.savePassagesWithDeletions.mockImplementation(async () => {
      work.setLabel('p1', '2.5');
      return { success: true };
    });

    expect((await saveStackWork(work)).outcome).toBe('saved');
    expect(work.store.dirty()).toEqual(['p1']);
  });

  describe('removed passages', () => {
    const saved = () => {
      const work = new WorkDocument({ workUuid: 'w1', schema });
      work.seedSpine([
        { uuid: 'a', label: '1', type: 'translation', sort: 10 },
        { uuid: 'b', label: '2', type: 'translation', sort: 11 },
        { uuid: 'c', label: '3', type: 'translation', sort: 12 },
      ]);
      ['a', 'b', 'c'].forEach((uuid) => {
        work.store.create(uuid, [para(uuid)]);
        work.store.peek(uuid)?.markSynced();
      });
      dataAccess.savePassagesWithDeletions.mockResolvedValue({ success: true });
      return work;
    };
    const lastCall = () =>
      dataAccess.savePassagesWithDeletions.mock.calls.at(-1)?.[0];

    // A delete used to survive until reload and then come back.
    it('deletes a removed passage, even when nothing else changed', async () => {
      const work = saved();
      work.remove(['b']);

      await saveStackWork(work);

      expect(lastCall().deletedUuids).toEqual(['b']);
      expect(lastCall().passages).toEqual([]);
      expect(work.spine.removedSinceSave()).toEqual([]);
    });

    // A merge used to save the joined text and keep the merged passage too.
    it('deletes the passage a merge joined into its neighbour', async () => {
      const work = saved();
      work.merge('b');

      await saveStackWork(work);

      expect(lastCall().deletedUuids).toEqual(['b']);
      expect(lastCall().passages.map((p: { uuid: string }) => p.uuid)).toEqual([
        'a',
      ]);
    });

    it('deletes nothing once an undo puts the passage back', async () => {
      const work = saved();
      work.remove(['b']);
      work.undo();

      await saveStackWork(work);

      expect(dataAccess.savePassagesWithDeletions).not.toHaveBeenCalled();
    });

    // A split then undone leaves the tail's document dirty with no passage;
    // counted, it held the Save button on after every save.
    it('does not count a dirty document whose passage has gone', async () => {
      const work = saved();
      work.split('a', 1);
      work.undo();
      await saveStackWork(work);
      expect(hasUnsavedStackChanges(work)).toBe(false);
    });

    // The server deleted `b`; undo brings it back with its old content, which
    // nothing marked edited, so it was never saved again.
    it('saves a passage put back after a save deleted it', async () => {
      const work = saved();
      work.remove(['b']);
      await saveStackWork(work);

      work.undo();
      expect(hasUnsavedStackChanges(work)).toBe(true);
      await saveStackWork(work);

      const call = lastCall();
      expect(call.passages.map((p: { uuid: string }) => p.uuid)).toContain('b');
      expect(call.anchors.b).toEqual({ after: 'a' });
      expect(call.deletedUuids).toEqual([]);
    });

    it('deletes a new passage removed while its save was running', async () => {
      const work = saved();
      const created = work.split('a', 1)?.uuid ?? '';
      dataAccess.savePassagesWithDeletions.mockImplementationOnce(async () => {
        work.remove([created]);
        return { success: true };
      });
      dataAccess.getPassageSorts.mockResolvedValue(new Map());

      await saveStackWork(work);
      expect(work.spine.removedSinceSave()).toEqual([created]);

      await saveStackWork(work);
      expect(lastCall().deletedUuids).toEqual([created]);
    });

    it('keeps a removal to delete when the save fails', async () => {
      const work = saved();
      work.remove(['b']);
      dataAccess.savePassagesWithDeletions.mockResolvedValue({
        success: false,
      });

      await saveStackWork(work);

      expect(work.spine.removedSinceSave()).toEqual(['b']);
    });
  });

  // A document marked synced on a failed write would drop the edit from the
  // next save.
  it('leaves a passage dirty when the write fails', async () => {
    const work = build();
    edit(work, 'p0', 'changed');
    dataAccess.savePassagesWithDeletions.mockResolvedValue({
      success: false,
      error: 'nope',
    });

    expect((await saveStackWork(work)).outcome).toBe('failed');
    expect(work.store.dirty()).toEqual(['p0']);
  });

  // The answer was lost: the server may hold this save, with labels and sorts
  // the work never heard about. Nothing is settled and nothing read back, so
  // the caller can replace the work with what the server has.
  it('settles nothing when the save may have been applied', async () => {
    const work = new WorkDocument({ workUuid: 'w1', schema });
    work.seedSpine([
      { uuid: 'a', label: '1', type: 'translation', sort: 10 },
      { uuid: 'b', label: '2', type: 'translation', sort: 11 },
      { uuid: 'c', label: '3', type: 'translation', sort: 12 },
    ]);
    ['a', 'b', 'c'].forEach((uuid) => {
      work.store.create(uuid, [para(uuid)]);
      work.store.peek(uuid)?.markSynced();
    });
    edit(work, 'a', 'changed');
    const created = work.split('a', 1)?.uuid ?? '';
    work.remove(['b']);
    dataAccess.savePassagesWithDeletions.mockResolvedValue({
      success: false,
      outcomeUnknown: true,
      error: 'The save may have been applied: fetch failed',
    });

    const report = await saveStackWork(work);

    expect(report.outcome).toBe('unknown');
    expect(report.unconfirmed?.sent.sort()).toEqual(['a', created].sort());
    expect(report.unconfirmed?.inserted).toEqual([created]);
    expect(report.unconfirmed?.deleted).toEqual(['b']);
    expect(report.unconfirmed?.newerChanges()).toBe(0);
    expect(work.store.dirty().sort()).toEqual(['a', created].sort());
    expect(work.spine.removedSinceSave()).toEqual(['b']);
    expect(work.spine.meta(created)?.sort).toBeUndefined();
    expect(dataAccess.getPassageSorts).not.toHaveBeenCalled();

    // Edited again, and removed since: a reload would discard both.
    edit(work, 'a', 'again');
    work.remove(['c']);
    expect(report.unconfirmed?.newerChanges()).toBe(2);

    // As would removing the passage it inserted, which was never stored.
    work.remove([created]);
    expect(report.unconfirmed?.newerChanges()).toBe(3);
  });

  describe('a save whose answer was lost', () => {
    /** A work whose passages are all stored. */
    const stored = () => {
      const work = new WorkDocument({ workUuid: 'w1', schema });
      work.seedSpine(
        ['p0', 'p1', 'p2'].map((uuid, i) => ({
          uuid,
          label: String(i + 1),
          type: 'translation',
          sort: i,
        })),
      );
      ['p0', 'p1', 'p2'].forEach((uuid) => {
        work.store.create(uuid, [para(uuid)]);
        work.store.peek(uuid)?.markSynced();
      });
      return work;
    };

    beforeEach(() =>
      dataAccess.savePassagesWithDeletions.mockResolvedValue({
        success: false,
        outcomeUnknown: true,
        error: 'The save may have been applied: fetch failed',
      }),
    );

    // Sending it again writes the same thing.
    it('can be sent again when it only changed content', async () => {
      const work = stored();
      edit(work, 'p0', 'changed');

      const report = await saveStackWork(work);

      expect(report.unconfirmed?.replayable).toBe(true);
    });

    it('cannot be sent again when it inserted a passage', async () => {
      const work = stored();
      const created = work.split('p0', 1)?.uuid ?? '';
      work.store.peek('p0')?.markSynced();

      const report = await saveStackWork(work);

      expect(report.unconfirmed?.sent).toEqual([created]);
      expect(report.unconfirmed?.replayable).toBe(false);
    });

    it('cannot be sent again when it deleted a passage', async () => {
      const work = stored();
      work.remove(['p1']);

      const report = await saveStackWork(work);

      expect(report.unconfirmed?.sent).toEqual([]);
      expect(report.unconfirmed?.deleted).toEqual(['p1']);
      expect(report.unconfirmed?.replayable).toBe(false);
    });
  });

  // A commit whose answer was lost comes back as a value; a throw is a bug
  // before the request, which wrote nothing.
  it('fails a save that threw', async () => {
    const work = build();
    edit(work, 'p0', 'changed');
    dataAccess.savePassagesWithDeletions.mockRejectedValue(new Error('bug'));

    expect(await saveStackWork(work)).toEqual({ outcome: 'failed' });
    expect(work.store.dirty()).toEqual(['p0']);
  });

  it('sends loaded comment anchor uuids on save and updates them once synced', async () => {
    const work = createStackWorkDocument({ workUuid: 'w1' });
    const dto: PassageDTO = {
      uuid: 'p1',
      work_uuid: 'w1',
      sort: 1,
      type: 'translation',
      label: '1.1',
      content: 'Homage to the Buddha.',
      annotations: [
        {
          uuid: 'comment-ann-1',
          passage_uuid: 'p1',
          type: 'comment',
          start: 0,
          end: 6,
          content: [{ uuid: 'thread-1' }],
        },
      ],
    };
    const seed = stackSeedFromPassage(
      passageFromDTO(
        dto,
        annotationsFromDTO(dto.annotations ?? [], dto.content.length),
      ),
    );
    work.seedSpine([seed.meta]);
    work.store.create('p1', seed.content);
    work.store.peek('p1')?.markSynced();

    // Remove the comment mark from the passage content and save.
    work.store.ensure('p1').replaceContent({
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          attrs: { uuid: 'para-1' },
          content: [{ type: 'text', text: 'Homage to the Buddha.' }],
        },
      ],
    });
    dataAccess.savePassagesWithDeletions.mockResolvedValue({ success: true });

    expect((await saveStackWork(work)).outcome).toBe('saved');
    expect(
      dataAccess.savePassagesWithDeletions.mock.calls[0][0]
        .knownCommentAnnotationUuids,
    ).toEqual(['comment-ann-1']);
    expect(work.store.peek('p1')?.loadedCommentAnnotations()).toEqual([]);
  });

  it('sends loaded comment anchor uuids with a move', async () => {
    const work = createStackWorkDocument({ workUuid: 'w1' });
    const dtos: PassageDTO[] = [
      {
        uuid: 'p1',
        work_uuid: 'w1',
        sort: 1,
        type: 'translation',
        label: '1.1',
        content: 'Homage to the Buddha.',
        annotations: [
          {
            uuid: 'comment-ann-1',
            passage_uuid: 'p1',
            type: 'comment',
            start: 0,
            end: 6,
            content: [{ uuid: 'thread-1' }],
          },
        ],
      },
      {
        uuid: 'p2',
        work_uuid: 'w1',
        sort: 2,
        type: 'translation',
        label: '1.2',
        content: 'Thus did I hear.',
        annotations: [],
      },
    ];
    const seeds = dtos.map((dto) =>
      stackSeedFromPassage(
        passageFromDTO(
          dto,
          annotationsFromDTO(dto.annotations ?? [], dto.content.length),
        ),
      ),
    );
    work.seedSpine(seeds.map((seed) => seed.meta));
    seeds.forEach((seed) => {
      work.store.create(seed.meta.uuid, seed.content);
      work.store.peek(seed.meta.uuid)?.markSynced();
    });
    expect(work.movePassages(['p1'], { uuid: 'p2', edge: 'after' })).toBe(true);
    dataAccess.savePassagesWithDeletions.mockResolvedValue({ success: true });

    expect((await saveStackWork(work)).outcome).toBe('saved');
    const sent = dataAccess.savePassagesWithDeletions.mock.calls[0][0];
    expect(sent.moves).toEqual({ p1: { after: 'p2' } });
    expect(sent.knownCommentAnnotationUuids).toEqual(['comment-ann-1']);
  });

  it('keeps knownCommentAnnotations unchanged when a save fails', async () => {
    const work = createStackWorkDocument({ workUuid: 'w1' });
    const dto: PassageDTO = {
      uuid: 'p1',
      work_uuid: 'w1',
      sort: 1,
      type: 'translation',
      label: '1.1',
      content: 'Homage to the Buddha.',
      annotations: [
        {
          uuid: 'comment-ann-1',
          passage_uuid: 'p1',
          type: 'comment',
          start: 0,
          end: 6,
          content: [{ uuid: 'thread-1' }],
        },
      ],
    };
    const seed = stackSeedFromPassage(
      passageFromDTO(
        dto,
        annotationsFromDTO(dto.annotations ?? [], dto.content.length),
      ),
    );
    work.seedSpine([seed.meta]);
    work.store.create('p1', seed.content);
    work.store.peek('p1')?.markSynced();

    work.store.ensure('p1').replaceContent({
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          attrs: { uuid: 'para-1' },
          content: [{ type: 'text', text: 'Homage to the Buddha.' }],
        },
      ],
    });
    dataAccess.savePassagesWithDeletions.mockResolvedValue({
      success: false,
      error: 'network error',
    });

    expect((await saveStackWork(work)).outcome).toBe('failed');
    expect(work.store.peek('p1')?.loadedCommentAnnotations()).toEqual([
      'comment-ann-1',
    ]);
  });
});

describe('applyServerPassages', () => {
  const replaced = (uuid: string, text: string) => ({
    uuid,
    json: { type: 'passage', content: [para(text)] },
  });

  it('replaces a held passage, so its next save sends the server text', () => {
    const work = build();
    applyServerPassages(work, [replaced('p1', 'replaced')]);
    expect(work.store.peek('p1')?.text).toBe('replaced');
    expect(hasUnsavedStackChanges(work)).toBe(false);

    edit(work, 'p1', 'replaced, then edited');
    expect(dirtyPassages(work).map((p) => p.content)).toEqual([
      'replaced, then edited',
    ]);
  });

  it('leaves a passage with unsaved edits alone', () => {
    const error = jest.spyOn(console, 'error').mockImplementation(() => null);
    const work = build();
    edit(work, 'p1', 'mine');
    applyServerPassages(work, [replaced('p1', 'theirs')]);
    expect(work.store.peek('p1')?.text).toBe('mine');
    error.mockRestore();
  });

  it('ignores passages the stack does not hold', () => {
    const work = build();
    applyServerPassages(work, [replaced('elsewhere', 'x')]);
    expect(work.store.peek('elsewhere')).toBeNull();
  });
});

describe('trackEdits', () => {
  it('moves with each edit, though the same passage stays changed', () => {
    const work = build();
    const edits = trackEdits([work]);
    const seen = [edits.revision()];
    edit(work, 'p0', 'one');
    seen.push(edits.revision());
    edit(work, 'p0', 'two');
    seen.push(edits.revision());
    work.remove(['p1']);
    seen.push(edits.revision());
    expect(new Set(seen).size).toBe(seen.length);
    edits.stop();
  });

  it('stays put while nothing is edited', () => {
    const work = build();
    const edits = trackEdits([work]);
    const before = edits.revision();
    work.store.peek('p2');
    expect(edits.revision()).toBe(before);
    edits.stop();
  });
});

// The save has nothing to write for a passage added and deleted
// before it, so the labels shown must be the stored ones.
describe('saving after a new passage was added beside a label gap', () => {
  beforeEach(() => {
    dataAccess.savePassagesWithDeletions.mockReset();
    dataAccess.savePassagesWithDeletions.mockResolvedValue({ success: true });
    dataAccess.getPassageSorts.mockReset();
  });

  const gapped = () => {
    const work = new WorkDocument({ workUuid: 'w1', schema });
    work.seedSpine(
      ['1.1.41', '1.1.43', '1.1.44'].map((label, i) => ({
        uuid: `p${i}`,
        label,
        type: 'translation' as const,
        sort: 10 * (i + 1),
      })),
    );
    ['p0', 'p1', 'p2'].forEach((uuid) => {
      work.store.create(uuid, [para(uuid)]);
      work.store.peek(uuid)?.markSynced();
    });
    return work;
  };
  const labelsOf = (work: WorkDocument) =>
    work.spine.entries().map((entry) => entry.label);
  const add = (work: WorkDocument) =>
    work.insert({ type: 'translation' }, 1).uuid;

  it('has nothing to save once it is deleted, and shows the gap', async () => {
    const work = gapped();
    work.remove([add(work)]);
    expect(labelsOf(work)).toEqual(['1.1.41', '1.1.43', '1.1.44']);
    expect(hasUnsavedStackChanges(work)).toBe(false);
    expect((await saveStackWork(work)).outcome).toBe('none');
  });

  it('saves a later passage under its stored label', async () => {
    const work = gapped();
    work.remove([add(work)]);
    edit(work, 'p2', 'changed');
    await saveStackWork(work);
    expect(
      dataAccess.savePassagesWithDeletions.mock.calls[0][0].passages,
    ).toEqual([expect.objectContaining({ uuid: 'p2', label: '1.1.44' })]);
  });

  it('closes the gap when it is saved before it is deleted', async () => {
    const work = gapped();
    const added = add(work);
    dataAccess.getPassageSorts.mockResolvedValue(
      new Map([
        ['p1', 21],
        ['p2', 31],
        [added, 11],
      ]),
    );
    await saveStackWork(work);
    work.remove([added]);
    expect(labelsOf(work)).toEqual(['1.1.41', '1.1.42', '1.1.43']);
    dataAccess.savePassagesWithDeletions.mockResolvedValue({
      success: true,
      renumberedPassages: [
        { uuid: 'p1', label: '1.1.42' },
        { uuid: 'p2', label: '1.1.43' },
      ],
    });
    await saveStackWork(work);
    expect(
      dataAccess.savePassagesWithDeletions.mock.calls[1][0].deletedUuids,
    ).toEqual([added]);

    // Stored now, so they are what a later add and delete goes back to.
    work.remove([add(work)]);
    expect(labelsOf(work)).toEqual(['1.1.41', '1.1.42', '1.1.43']);
  });

  it('goes back to the labels the save gave', async () => {
    const work = gapped();
    work.remove(['p0']);
    dataAccess.savePassagesWithDeletions.mockResolvedValue({
      success: true,
      renumberedPassages: [
        { uuid: 'p1', label: '1.1.41' },
        { uuid: 'p2', label: '1.1.42' },
      ],
    });
    await saveStackWork(work);
    work.remove([add(work)]);
    expect(labelsOf(work)).toEqual(['1.1.41', '1.1.42']);
  });
});
