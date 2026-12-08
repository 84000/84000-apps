import {
  EditorState,
  Plugin,
  Selection,
  TextSelection,
} from '@tiptap/pm/state';
import { EditorView } from '@tiptap/pm/view';

import { glossaryDefinitionToContent, glossarySchema } from './glossary-codec';
import { glossaryClipboard } from './glossary-editor-extensions';

// See PassageStackController.spec.ts — building the schema reaches
// `data-access/ssr` through two client barrels that leak it.
jest.mock('next/server', () => ({
  NextRequest: class {},
  NextResponse: class {},
}));
jest.mock('resend', () => ({ Resend: class {} }));

const STORED =
  '<p class="definition">A <span data-glossary-id="x">god</span> of the sky.</p>';

/** A clipboard or drag event over a plain record; jsdom has no DataTransfer. */
const transferEvent = (
  type: string,
  data: Record<string, string>,
  property = type === 'drop' ? 'dataTransfer' : 'clipboardData',
) => {
  const event = new Event(type, { bubbles: true, cancelable: true });
  Object.defineProperty(event, property, {
    value: {
      getData: (format: string) => data[format] ?? '',
      setData: (format: string, value: string) => {
        data[format] = value;
      },
      clearData: () => {
        Object.keys(data).forEach((format) => delete data[format]);
      },
    },
  });
  return event;
};

/** A definition editor that has copied its marked-up `god`. */
const copiedGod = () => {
  const doc = glossarySchema().nodeFromJSON({
    type: 'doc',
    content: glossaryDefinitionToContent(STORED),
  });
  const view = new EditorView(document.createElement('div'), {
    state: EditorState.create({
      doc,
      plugins: [new Plugin({ props: glossaryClipboard() })],
    }),
  });
  view.dispatch(
    view.state.tr.setSelection(TextSelection.create(view.state.doc, 3, 6)),
  );
  const copied: Record<string, string> = {};
  view.dom.dispatchEvent(transferEvent('copy', copied));
  view.dispatch(view.state.tr.setSelection(Selection.atEnd(view.state.doc)));
  return { view, copied };
};

const markupCount = (view: EditorView) =>
  JSON.stringify(view.state.doc.toJSON()).match(/"definitionMarkup"/g)
    ?.length ?? 0;

/** Drops `data` at the end of the definition, from `dragging` if given. */
const dropAtEnd = (
  view: EditorView,
  data: Record<string, string>,
  dragging: EditorView['dragging'] = null,
) => {
  const end = view.state.doc.content.size - 1;
  jest
    .spyOn(view, 'posAtCoords')
    .mockReturnValue({ pos: end, inside: -1 } as ReturnType<
      EditorView['posAtCoords']
    >);
  view.dragging = dragging;
  view.dom.dispatchEvent(transferEvent('drop', data));
};

describe('pasting into a glossary definition', () => {
  it('pastes the copied word plain when the clipboard holds only text', () => {
    const { view } = copiedGod();
    view.dom.dispatchEvent(transferEvent('paste', { 'text/plain': 'god' }));
    expect(view.state.doc.textContent).toBe('A god of the sky.god');
    expect(markupCount(view)).toBe(1);
  });

  it('pastes the copied word as it was from the copied HTML', () => {
    const { view, copied } = copiedGod();
    view.dom.dispatchEvent(transferEvent('paste', { ...copied }));
    expect(view.state.doc.textContent).toBe('A god of the sky.god');
    expect(markupCount(view)).toBe(2);
  });

  it('drops the copied word plain when the drop holds only text', () => {
    const { view } = copiedGod();
    dropAtEnd(view, { 'text/plain': 'god' });
    expect(view.state.doc.textContent).toBe('A god of the sky.god');
    expect(markupCount(view)).toBe(1);
  });

  it('drops the copied word as it was from the copied HTML', () => {
    const { view, copied } = copiedGod();
    dropAtEnd(view, { ...copied });
    expect(markupCount(view)).toBe(2);
  });

  it('keeps the markup of a word dragged within the editor', () => {
    const { view } = copiedGod();
    const slice = view.state.doc.slice(3, 6);
    dropAtEnd(view, { 'text/plain': 'god' }, {
      slice,
      move: false,
    } as EditorView['dragging']);
    expect(view.state.doc.textContent).toBe('A god of the sky.god');
    expect(markupCount(view)).toBe(2);
  });
});
