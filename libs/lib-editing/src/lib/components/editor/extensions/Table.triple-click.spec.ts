import { Editor } from '@tiptap/core';
import { CellSelection } from '@tiptap/pm/tables';
import type { EditorView } from '@tiptap/pm/view';

import { buildStackSchemaExtensions } from '../../stack/stack-extensions';

// See PassageStackController.spec.ts — building the schema reaches
// `data-access/ssr` through two client barrels that leak it.
jest.mock('next/server', () => ({
  NextRequest: class {},
  NextResponse: class {},
}));
jest.mock('resend', () => ({ Resend: class {} }));

const cell = (text: string) => ({
  type: 'tableCell',
  content: [
    {
      type: 'paragraph',
      attrs: { uuid: text },
      content: [{ type: 'text', text }],
    },
  ],
});

const createEditor = () =>
  new Editor({
    element: document.createElement('div'),
    extensions: buildStackSchemaExtensions(),
    content: {
      type: 'doc',
      content: [
        {
          type: 'table',
          content: [{ type: 'tableRow', content: [cell('one'), cell('two')] }],
        },
      ],
    },
  });

/** Presses the mouse inside the text `two`; jsdom has no layout. */
const pressInTwo = (editor: Editor, init: MouseEventInit) => {
  let pos = -1;
  editor.state.doc.descendants((node, at) => {
    if (node.text === 'two') pos = at + 1;
  });
  jest
    .spyOn(editor.view, 'posAtCoords')
    .mockReturnValue({ pos, inside: -1 } as ReturnType<
      EditorView['posAtCoords']
    >);
  const target = editor.view.dom.querySelectorAll('p')[1];
  target.dispatchEvent(
    new MouseEvent('mousedown', { bubbles: true, cancelable: true, ...init }),
  );
};

describe('TableKit triple click', () => {
  it('selects the whole cell on a triple click', () => {
    const editor = createEditor();
    pressInTwo(editor, { button: 0, detail: 3 });
    const { selection } = editor.state;
    expect(selection).toBeInstanceOf(CellSelection);
    expect(editor.state.doc.textBetween(selection.from, selection.to)).toBe(
      'two',
    );
    editor.destroy();
  });

  it('leaves a single click to the editor', () => {
    const editor = createEditor();
    pressInTwo(editor, { button: 0, detail: 1 });
    expect(editor.state.selection).not.toBeInstanceOf(CellSelection);
    editor.destroy();
  });
});
