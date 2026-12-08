import { Editor } from '@tiptap/core';

import { buildStackSchemaExtensions } from '../../../stack/stack-extensions';

const HREF = 'https://example.org/x';

/** A translation-editor (stack schema) editor with a link in its only paragraph. */
const createEditor = () => {
  // Attached, so the view sees the mouseup it listens for on the document.
  const element = document.body.appendChild(document.createElement('div'));
  const editor = new Editor({
    element,
    extensions: buildStackSchemaExtensions(),
    content: `<p>Before <a href="${HREF}">the link</a> after.</p>`,
  });
  const anchor = editor.view.dom.querySelector('a') as HTMLAnchorElement;
  // jsdom has no layout: every press lands inside the link.
  const inside = editor.state.doc.textContent.indexOf('the link') + 4;
  jest
    .spyOn(editor.view, 'posAtCoords')
    .mockReturnValue({ pos: inside, inside: -1 });
  jest
    .spyOn(editor.view, 'coordsAtPos')
    .mockReturnValue({ left: 0, right: 0, top: 0, bottom: 0 });
  return { editor, anchor, element };
};

/** A real left click: mousedown, mouseup and click on the link. */
const click = (anchor: HTMLAnchorElement) => {
  for (const type of ['mousedown', 'mouseup', 'click'])
    anchor.dispatchEvent(
      new MouseEvent(type, { bubbles: true, button: 0, detail: 1 }),
    );
};

describe('Link in the translation editor', () => {
  let open: jest.SpyInstance;

  beforeEach(() => {
    open = jest.spyOn(window, 'open').mockImplementation(() => null);
  });

  afterEach(() => open.mockRestore());

  // prosemirror-view 1.43 and later stop calling click handlers for a plain
  // click outside the selection, so this fails if the version moves past 1.42.
  it('opens the link once on a plain left click', () => {
    const { editor, anchor, element } = createEditor();
    editor.commands.setTextSelection(1);
    click(anchor);
    expect(open).toHaveBeenCalledTimes(1);
    expect(open).toHaveBeenCalledWith(HREF, '_blank');
    editor.destroy();
    element.remove();
  });
});
