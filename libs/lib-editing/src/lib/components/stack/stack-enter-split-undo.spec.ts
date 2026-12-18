import { Editor } from '@tiptap/core';
import { PassageLoader } from '@eightyfourthousand/lib-doc-model';

import { PassageStackController } from './PassageStackController';
import { flush, seed, source } from './stack-controller.fixture';
import { saveStackWork } from './stack-save';
import { createStackWorkDocument } from './stack-work';
import type { StackPassageSeed } from './types';

// See PassageStackController.spec.ts — building the stack schema reaches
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

type SavedRow = { label: string; content: string; sort: number };

/**
 * Three saved passages, a controller over them, and a fake table the save
 * writes to, so "the saved rows" can be read back after each step.
 */
const setup = async (
  content: Partial<Record<string, StackPassageSeed['content']>> = {},
) => {
  const all = [0, 1, 2].map((i) => {
    const base = seed(`p${i}`, `${i + 1}`, `passage ${i} text`);
    return {
      ...base,
      meta: { ...base.meta, sort: 10 + i },
      // A saved block has a uuid, which Enter copies onto the block it makes
      // and the editor then replaces on one of the two.
      content: content[`p${i}`] ?? [
        { ...base.content[0], attrs: { uuid: `block-${i}` } },
      ],
    };
  });
  const work = createStackWorkDocument({
    workUuid: 'work-1',
    loader: new PassageLoader({ sources: [source(all)], buffer: 0 }),
  });
  work.seedSpine(all.map((entry) => entry.meta));
  const controller = new PassageStackController({
    work,
    charCounts: all.map((entry) => [entry.meta.uuid, entry.charCount] as const),
  });
  controller.setVisibleRange({ start: 0, end: all.length });
  await flush();
  all.forEach((entry) => work.store.peek(entry.meta.uuid)?.markSynced());

  // The server's table: it keeps a sort for a row it has seen, and drops a
  // deleted one.
  const rows = new Map<string, SavedRow>();
  let nextSort = 100;
  dataAccess.getPassageSorts.mockResolvedValue(new Map());
  dataAccess.savePassagesWithDeletions.mockImplementation(
    async ({ passages, deletedUuids }) => {
      passages.forEach((p: SavedRow & { uuid: string }) =>
        rows.set(p.uuid, {
          label: p.label,
          content: p.content,
          sort: rows.get(p.uuid)?.sort ?? nextSort++,
        }),
      );
      deletedUuids.forEach((uuid: string) => rows.delete(uuid));
      return {
        success: true,
        passages: passages.map((p: { uuid: string }) => ({
          uuid: p.uuid,
          sort: rows.get(p.uuid)?.sort,
        })),
      };
    },
  );
  const savedContents = () =>
    [...rows.values()].map(({ content: text }) => text).sort();

  const editors = new Map<string, Editor>();
  const open = (uuid: string) => {
    const element = document.createElement('div');
    document.body.append(element);
    const editor = new Editor({
      element,
      extensions: controller.buildEditorExtensions(uuid),
    });
    controller.registerEditor(uuid, editor);
    editors.set(uuid, editor);
    return editor;
  };
  /** The passages on screen: each one's label and its blocks' text. */
  const screen = () =>
    work.spine.entries().map((entry) => ({
      label: entry.label,
      blocks: work.store
        .peek(entry.uuid)
        ?.toNode()
        .content.content.map((block) => block.textContent),
    }));
  return { work, controller, open, editors, screen, rows, savedContents };
};

const press = (editor: Editor, key: string) =>
  editor.view.someProp('handleKeyDown', (handler) =>
    handler(
      editor.view,
      new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }),
    ),
  );

const enterTwice = (editor: Editor) => {
  editor.commands.focus('end');
  press(editor, 'Enter');
  press(editor, 'Enter');
};

describe('undo and redo after splitting a passage with Enter twice', () => {
  // Saving an empty block warns that it has no text; it is saved as nothing.
  beforeEach(() => {
    jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  });

  afterEach(() => {
    document.body.innerHTML = '';
    jest.restoreAllMocks();
    jest.clearAllMocks();
  });

  it('undoes the whole split in one step and redoes it in one', async () => {
    const { work, controller, open, screen } = await setup();
    const editor = open('p1');
    const before = screen();

    enterTwice(editor);
    const split = screen();
    expect(split.map((p) => p.label)).toEqual(['1', '2', '3', '4']);
    expect(split[1].blocks).toEqual(['passage 1 text']);
    expect(work.log.depth).toBe(1);

    // Focus moves to the new passage and opens its editor, which must find
    // nothing to fix up: an edit there would be an entry of its own, and the
    // first undo would take that instead of the split.
    open(work.spine.entries()[2].uuid);
    expect(work.log.depth).toBe(1);

    // One undo puts back the passage as it was before either keypress: the
    // empty block from the first Enter does not stay behind.
    controller.undo();
    expect(screen()).toEqual(before);
    expect(editor.getJSON().content).toHaveLength(1);
    expect(work.log.depth).toBe(0);

    controller.redo();
    expect(screen()).toEqual(split);
    expect(work.log.redoDepth).toBe(0);
  });

  it('leaves the saved rows as they were after undo, and as split after redo', async () => {
    const { controller, open, screen, rows, savedContents } = await setup();
    const editor = open('p1');
    enterTwice(editor);
    const split = screen();

    controller.undo();
    await saveStackWork(controller.work);
    expect(screen().map((p) => p.label)).toEqual(['1', '2', '3']);
    expect([...rows.keys()]).toEqual(['p1']);
    expect(savedContents()).toEqual(['passage 1 text']);

    controller.redo();
    await saveStackWork(controller.work);
    expect(screen()).toEqual(split);
    expect(rows.size).toBe(2);
    expect(savedContents()).toEqual(['', 'passage 1 text']);
  });

  // The split is saved first, so undoing it has a row to delete.
  it('deletes the saved passage when a save came between the split and the undo', async () => {
    const { work, controller, open, screen, rows } = await setup();
    const editor = open('p1');
    const before = screen();
    enterTwice(editor);
    const created = work.spine.entries()[2].uuid;
    await saveStackWork(work);
    expect(rows.has(created)).toBe(true);

    controller.undo();
    expect(screen()).toEqual(before);
    expect(work.spine.removedSinceSave()).toEqual([created]);
    await saveStackWork(work);
    expect(rows.has(created)).toBe(false);
    expect([...rows.keys()]).toEqual(['p1']);

    controller.redo();
    await saveStackWork(work);
    expect(screen().map((p) => p.label)).toEqual(['1', '2', '3', '4']);
    expect(rows.has(created)).toBe(true);
  });

  // The first Enter's entry used to stay in the log after the split removed
  // its block, so the next undo found nothing to take back and reached past
  // another passage's later edit to this passage's earlier one.
  it('takes the edits that came before the split back in the order they were made', async () => {
    const { controller, open, screen } = await setup();
    const first = open('p1');
    const second = open('p2');
    const stop = (uuid: string) =>
      controller.work.store.peek(uuid)?.undoManager.stopCapturing();
    first.commands.focus('end');
    first.commands.insertContent('X');
    stop('p1');
    second.commands.focus('end');
    second.commands.insertContent('Y');
    stop('p2');

    enterTwice(first);
    controller.undo();
    expect(screen().map((p) => p.blocks)).toEqual([
      ['passage 0 text'],
      ['passage 1 textX'],
      ['passage 2 textY'],
    ]);
    controller.undo();
    expect(screen().map((p) => p.blocks)).toEqual([
      ['passage 0 text'],
      ['passage 1 textX'],
      ['passage 2 text'],
    ]);
    controller.undo();
    expect(screen()[1].blocks).toEqual(['passage 1 text']);
  });

  // Typing straight before the Enters shares a history item with the first
  // Enter, so undoing that item would take the typing too. The split must
  // leave it alone.
  it('keeps typing made just before the Enters', async () => {
    const { controller, open, screen } = await setup();
    const editor = open('p1');
    editor.commands.focus('end');
    editor.commands.insertContent('X');

    enterTwice(editor);
    expect(screen()[1].blocks).toEqual(['passage 1 textX']);

    controller.undo();
    expect(screen()[1].blocks).toEqual(['passage 1 textX', '']);
    expect(screen().map((p) => p.label)).toEqual(['1', '2', '3']);
    controller.redo();
    expect(screen()[1].blocks).toEqual(['passage 1 textX']);
    expect(screen().map((p) => p.label)).toEqual(['1', '2', '3', '4']);
  });

  // A passage that already ended in an empty block was never given one by an
  // Enter, so its typing is not the edit to take back.
  it('keeps the typing before an empty block that was already there', async () => {
    const empty = { type: 'paragraph' };
    const { controller, open, screen } = await setup({
      p1: [
        { type: 'paragraph', content: [{ type: 'text', text: 'passage 1' }] },
        empty,
      ],
    });
    const editor = open('p1');
    editor.commands.focus('end');
    editor.commands.insertContentAt(1, 'X');
    controller.work.store.peek('p1')?.undoManager.stopCapturing();

    editor.commands.focus('end');
    press(editor, 'Enter');
    expect(screen()[1].blocks).toEqual(['Xpassage 1']);
    expect(screen()).toHaveLength(4);

    controller.undo();
    expect(screen()[1].blocks).toEqual(['Xpassage 1', '']);
    expect(screen()).toHaveLength(3);
    controller.undo();
    expect(screen()[1].blocks).toEqual(['passage 1', '']);
  });
});
