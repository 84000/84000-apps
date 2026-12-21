import { render } from '@testing-library/react';
import type { Editor } from '@tiptap/core';

import { stackEditing } from './stack-editing';
import type { StackEditingMenusProps } from './types';

const mockBibliographyMenu = jest.fn();
jest.mock('../editor/menus', () => ({
  BibliographyBubbleMenu: (props: unknown) => {
    mockBibliographyMenu(props);
    return null;
  },
  TranslationBubbleMenu: () => null,
}));
jest.mock('../editor/extensions/Mention/MentionAdvancedOverlay', () => ({
  MentionAdvancedOverlay: () => null,
}));
jest.mock('./BibliographyRowMenu', () => ({ BibliographyRowMenu: () => null }));
jest.mock('./GlossaryEntryPanel', () => ({ GlossaryEntryPanel: () => null }));
jest.mock('./GlossaryRowMenu', () => ({ GlossaryRowMenu: () => null }));
jest.mock('./StackPassageMenu', () => ({ StackPassageMenu: () => null }));
jest.mock('./StackPassageEditor', () => ({ StackPassageEditor: () => null }));
jest.mock('./StaticCommentMenu', () => ({ StaticCommentMenu: () => null }));
jest.mock('./bibliography-editor-extensions', () => ({
  buildBibliographyEditorExtensions: () => [],
}));
jest.mock('./glossary-editor-extensions', () => ({
  buildGlossaryEditorExtensions: () => [],
}));
jest.mock('./stack-editor-extensions', () => ({
  buildStackEditorExtensions: () => [],
}));

const editor = {} as Editor;

const renderMenus = (rows: 'bibliography' | 'glossary') => {
  const controller = {
    getFocusedUuid: () => 'row-1',
    getMeta: () => ({ type: rows === 'glossary' ? 'glossary' : 'entry' }),
    isReadOnly: () => false,
    getRows: () => rows,
    restructures: () => false,
    editsOutline: () => false,
  } as unknown as StackEditingMenusProps['controller'];
  const { Menus } = stackEditing;
  render(
    <Menus
      controller={controller}
      editor={editor}
      target={null}
      onClose={() => undefined}
    />,
  );
};

beforeEach(() => mockBibliographyMenu.mockClear());

describe('stack editing menus', () => {
  it('writes a comment on a definition selection to the glossary entry', () => {
    renderMenus('glossary');

    expect(mockBibliographyMenu).toHaveBeenCalledWith(
      expect.objectContaining({ editor, commentEntityType: 'glossary' }),
    );
  });

  it('writes a comment on a bibliography selection to the bibliography entry', () => {
    renderMenus('bibliography');

    const [props] = mockBibliographyMenu.mock.calls[0];
    expect(props.editor).toBe(editor);
    expect(props.commentEntityType ?? 'bibliography').toBe('bibliography');
  });
});
