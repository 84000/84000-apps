import { Editor, Extension, Node } from '@tiptap/core';
import type { Extensions } from '@tiptap/core';
import { Plugin } from '@tiptap/pm/state';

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

/** Claims every mousedown, as an extension that handles a press itself does. */
const ClaimsPress = Extension.create({
  name: 'claimsPress',
  addProseMirrorPlugins: () => [
    new Plugin({ props: { handleDOMEvents: { mousedown: () => true } } }),
  ],
});

/**
 * Extra extensions go first: Tiptap runs the plugins of an earlier-listed
 * extension after those of a later one of equal priority.
 */
const createEditor = (extra: Extensions = []) => {
  const editor = new Editor({
    element: document.createElement('div'),
    extensions: [...extra, Doc, Paragraph, Text, Link],
    content:
      '<p>Before <a href="https://example.org/x">the link</a> after.</p>',
  });
  // jsdom has no layout: every press lands inside the link.
  jest
    .spyOn(editor.view, 'posAtCoords')
    .mockReturnValue({ pos: 12, inside: -1, affinity: 0 });
  jest
    .spyOn(editor.view, 'coordsAtPos')
    .mockReturnValue({ left: 0, right: 0, top: 0, bottom: 0 });
  return editor;
};

/** Dispatches mouse events of the given types on the link, in order. */
const press = (editor: Editor, types: string[], init: MouseEventInit = {}) => {
  const anchor = editor.view.dom.querySelector('a') as HTMLAnchorElement;
  for (const type of types)
    anchor.dispatchEvent(
      new MouseEvent(type, { bubbles: true, button: 0, detail: 1, ...init }),
    );
};

const clickLink = (editor: Editor, init: MouseEventInit = {}) =>
  press(editor, ['mousedown', 'mouseup', 'click'], init);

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
    const anchor = editor.view.dom.querySelector('a') as HTMLAnchorElement;
    // A tap: touch events, then the mouse events the browser derives from it.
    for (const type of ['touchstart', 'touchend']) {
      const touch = new Event(type, { bubbles: true });
      const touches = type === 'touchstart' ? [{ clientX: 0, clientY: 0 }] : [];
      Object.assign(touch, { touches, changedTouches: touches });
      anchor.dispatchEvent(touch);
    }
    clickLink(editor);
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

  it('does not open when the click ends a drag that left a selection', () => {
    const editor = createEditor();
    editor.commands.setTextSelection(10);
    press(editor, ['mousedown']);
    editor.commands.setTextSelection({ from: 2, to: 12 });
    press(editor, ['click']);
    expect(open).not.toHaveBeenCalled();
    editor.destroy();
  });

  it('does not open when the press moved before the click', () => {
    const editor = createEditor();
    editor.commands.setTextSelection(10);
    press(editor, ['mousedown']);
    press(editor, ['mousemove'], { clientX: 20 });
    press(editor, ['mousemove', 'mouseup', 'click']);
    expect(open).not.toHaveBeenCalled();
    editor.destroy();
  });

  it('does not open when another extension claimed the press', () => {
    const editor = createEditor([ClaimsPress]);
    editor.commands.setTextSelection(10);
    clickLink(editor);
    expect(open).not.toHaveBeenCalled();
    editor.destroy();
  });

  it('does not open on a click with no press in the editor', () => {
    const editor = createEditor();
    editor.commands.setTextSelection(10);
    press(editor, ['click']);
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
