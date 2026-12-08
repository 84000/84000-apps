import { Editor, Node } from '@tiptap/core';

import { Link } from './Link';

const Doc = Node.create({ name: 'doc', topNode: true, content: 'block+' });
const Paragraph = Node.create({
  name: 'paragraph',
  group: 'block',
  content: 'inline*',
  parseHTML: () => [{ tag: 'p' }],
  renderHTML: () => ['p', 0],
});
const Text = Node.create({ name: 'text', group: 'inline' });

const createEditor = () =>
  new Editor({
    element: document.createElement('div'),
    extensions: [Doc, Paragraph, Text, Link],
    content:
      '<p>Before <a href="https://example.org/x">the link</a> after.</p>',
  });

const clickLink = (editor: Editor, init: MouseEventInit = {}) => {
  const anchor = editor.view.dom.querySelector('a') as HTMLAnchorElement;
  anchor.dispatchEvent(
    new MouseEvent('click', { bubbles: true, button: 0, detail: 1, ...init }),
  );
};

describe('Link', () => {
  let open: jest.SpyInstance;

  beforeEach(() => {
    open = jest.spyOn(window, 'open').mockImplementation(() => null);
  });

  afterEach(() => open.mockRestore());

  it('opens a link in a new tab on a plain click', () => {
    const editor = createEditor();
    editor.commands.setTextSelection(10);
    clickLink(editor);
    expect(open).toHaveBeenCalledWith('https://example.org/x', '_blank');
    editor.destroy();
  });

  it('opens a link clicked inside the selection and keeps the selection', () => {
    const editor = createEditor();
    editor.commands.setTextSelection({ from: 2, to: 20 });
    const event = new MouseEvent('mouseup', { button: 0 });
    Object.defineProperty(event, 'target', {
      value: editor.view.dom.querySelector('a'),
    });
    const handled = editor.view.someProp('handleClick', (handle) =>
      handle(editor.view, 12, event),
    );
    expect(handled).toBe(true);
    expect(open).toHaveBeenCalledWith('https://example.org/x', '_blank');
    expect(editor.state.selection.from).toBe(2);
    expect(editor.state.selection.to).toBe(20);
    editor.destroy();
  });

  it('opens a tapped link once', () => {
    const editor = createEditor();
    editor.commands.setTextSelection(10);
    jest
      .spyOn(editor.view, 'posAtCoords')
      .mockReturnValue({ pos: 12, inside: -1, affinity: 0 });
    const anchor = editor.view.dom.querySelector('a') as HTMLAnchorElement;
    // A tap: touch events, then the mouse events the browser derives from it.
    for (const type of ['touchstart', 'touchend']) {
      const touch = new Event(type, { bubbles: true });
      const touches = type === 'touchstart' ? [{ clientX: 0, clientY: 0 }] : [];
      Object.assign(touch, { touches, changedTouches: touches });
      anchor.dispatchEvent(touch);
    }
    for (const type of ['mousedown', 'mouseup', 'click'])
      anchor.dispatchEvent(
        new MouseEvent(type, { bubbles: true, button: 0, detail: 1 }),
      );
    expect(open).toHaveBeenCalledTimes(1);
    editor.destroy();
  });

  it.each([
    ['a shift-click', { shiftKey: true }],
    ['the second click of a double click', { detail: 2 }],
    ['a middle click', { button: 1 }],
  ])('does not open on %s', (_label, init) => {
    const editor = createEditor();
    editor.commands.setTextSelection(10);
    clickLink(editor, init);
    expect(open).not.toHaveBeenCalled();
    editor.destroy();
  });

  it('does not open when the click leaves a selection', () => {
    const editor = createEditor();
    editor.commands.setTextSelection({ from: 2, to: 12 });
    clickLink(editor);
    expect(open).not.toHaveBeenCalled();
    editor.destroy();
  });

  it('does not open in a read-only editor', () => {
    const editor = createEditor();
    editor.setEditable(false);
    clickLink(editor);
    expect(open).not.toHaveBeenCalled();
    editor.destroy();
  });
});
