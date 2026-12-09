import { Editor, type Extensions } from '@tiptap/core';

import { buildStackSchemaExtensions } from '../../stack/stack-extensions';
import { useTranslationExtensions } from '../hooks/useTranslationExtensions';
import { pastePlainText } from '../paste.fixture';

// See PassageStackController.spec.ts — building the stack schema reaches
// `data-access/ssr` through two client barrels that leak it.
jest.mock('next/server', () => ({
  NextRequest: class {},
  NextResponse: class {},
}));
jest.mock('resend', () => ({ Resend: class {} }));

const listsIn = (editor: Editor) => {
  let lists = 0;
  editor.state.doc.descendants((node) => {
    if (node.type.name === 'orderedList') {
      lists += 1;
    }
  });
  return lists;
};

const pasted = (extensions: Extensions, text: string) => {
  const editor = new Editor({ extensions });
  editor.commands.focus('end');
  pastePlainText(editor, text);
  const result = {
    lists: listsIn(editor),
    text: editor.state.doc.textBetween(0, editor.state.doc.content.size, '\n'),
  };
  editor.destroy();
  return result;
};

const PASTES = [
  '1. The Blessed One said',
  'iv. A roman line',
  '1. one\n2. two\n3. three',
];

describe.each([
  ['the stack editor', () => buildStackSchemaExtensions()],
  ['the tab editor', () => useTranslationExtensions().extensions as Extensions],
])('plain-text numbered paste in %s', (_name, extensions) => {
  it.each(PASTES)('keeps %j as text, not a list', (text) => {
    const result = pasted(extensions(), text);
    expect(result.lists).toBe(0);
    for (const line of text.split('\n')) {
      expect(result.text).toContain(line);
    }
  });

  it('still starts a list when `1. ` is typed', () => {
    const editor = new Editor({ extensions: extensions() });
    editor.commands.focus('end');
    editor.commands.insertContent('1.');
    const { from, to } = editor.state.selection;
    editor.view.someProp('handleTextInput', (handle) =>
      handle(editor.view, from, to, ' ', () => editor.state.tr),
    );
    expect(listsIn(editor)).toBe(1);
    editor.destroy();
  });
});

describe.each([
  ['the stack editor', () => buildStackSchemaExtensions()],
  ['the tab editor', () => useTranslationExtensions().extensions as Extensions],
])('task lists in %s', (_name, extensions) => {
  it('are not in the schema', () => {
    const editor = new Editor({ extensions: extensions() });
    expect(Object.keys(editor.schema.nodes)).not.toEqual(
      expect.arrayContaining(['taskList']),
    );
    expect(Object.keys(editor.schema.nodes)).not.toEqual(
      expect.arrayContaining(['taskItem']),
    );
    expect(editor.commands).not.toHaveProperty('toggleTaskList');
    editor.destroy();
  });
});
