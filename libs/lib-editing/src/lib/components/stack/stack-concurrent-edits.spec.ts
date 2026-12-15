import { Editor } from '@tiptap/core';
import { ySyncPluginKey } from '@tiptap/y-tiptap';
import {
  Doc,
  UndoManager,
  applyUpdate,
  encodeStateAsUpdate,
  encodeStateVector,
} from 'yjs';
import { PassageLoader } from '@eightyfourthousand/lib-doc-model';

import { source } from './stack-controller.fixture';
import { buildStackEditorExtensions } from './stack-editor-extensions';
import { createStackWorkDocument, trackTextOrigin } from './stack-work';
import type { StackKeyboardDelegate } from './types';

// See PassageStackController.spec.ts — building the stack schema reaches
// `data-access/ssr` through two client barrels that leak it.
jest.mock('next/server', () => ({
  NextRequest: class {},
  NextResponse: class {},
}));
jest.mock('resend', () => ({ Resend: class {} }));

const delegate: StackKeyboardDelegate = {
  focusRelative: () => false,
  splitAtSelection: () => false,
  insertPassageAfter: () => false,
  mergeWithPrevious: () => false,
  extendPassageSelection: () => false,
  undo: () => false,
  redo: () => false,
};

const editorOn = (doc: Doc) => {
  const fragment = doc.getXmlFragment('content');
  return new Editor({
    extensions: buildStackEditorExtensions({
      uuid: 'p1',
      fragment,
      undoManager: new UndoManager(fragment, {
        trackedOrigins: new Set([ySyncPluginKey]),
      }),
      delegate,
    }),
  });
};

/** A hydrated passage holding `content`, and an editor on a copy of it. */
const twoReplicas = async (content: object[]) => {
  const work = createStackWorkDocument({
    workUuid: 'work-1',
    loader: new PassageLoader({
      sources: [
        source([
          {
            meta: { uuid: 'p1', label: '1', type: 'translation' },
            content,
            charCount: 0,
          },
        ]),
      ],
      buffer: 0,
    }),
  });
  trackTextOrigin(work, ySyncPluginKey);
  work.seedSpine([{ uuid: 'p1', label: '1', type: 'translation' }]);
  await work.hydrateWindow({ start: 0, end: 1 });
  const held = work.store.peek('p1');
  if (!held) throw new Error('p1 not hydrated');
  const copy = new Doc();
  applyUpdate(copy, encodeStateAsUpdate(held.doc));
  return {
    a: { doc: held.doc, editor: editorOn(held.doc) },
    b: { doc: copy, editor: editorOn(copy) },
  };
};

/** Sends each document the updates it is missing from the other. */
const sync = (a: Doc, b: Doc) => {
  const toB = encodeStateAsUpdate(a, encodeStateVector(b));
  const toA = encodeStateAsUpdate(b, encodeStateVector(a));
  applyUpdate(b, toB);
  applyUpdate(a, toA);
};

const lines = (editor: Editor) => {
  const found: string[] = [];
  editor.state.doc.descendants((node) => {
    if (node.type.name === 'line') {
      found.push(node.textContent);
      return false;
    }
    return true;
  });
  return found;
};

// It takes a group of three lines or more.
const VERSE = ['one two three', 'four five', 'six seven'];

describe('concurrent edits to one passage', () => {
  // y-tiptap 3.3.1 moved the other replica's typing into the new empty line.
  it('keeps typing in its line when the other replica splits at its start', async () => {
    const { a, b } = await twoReplicas([
      {
        type: 'lineGroup',
        content: VERSE.map((text) => ({
          type: 'line',
          content: [{ type: 'text', text }],
        })),
      },
    ]);
    // The first line's text starts at 2: inside the group and the line.
    a.editor.commands.setTextSelection(2);
    a.editor.commands.keyboardShortcut('Enter');
    b.editor.commands.setTextSelection(2 + 'one'.length);
    b.editor.commands.insertContent(' typed');
    expect(lines(a.editor)).toEqual(['', ...VERSE]);
    expect(lines(b.editor)[0]).toBe('one typed two three');

    sync(a.doc, b.doc);

    const merged = ['', 'one typed two three', ...VERSE.slice(1)];
    expect(lines(a.editor)).toEqual(merged);
    expect(lines(b.editor)).toEqual(merged);
    a.editor.destroy();
    b.editor.destroy();
  });
});
