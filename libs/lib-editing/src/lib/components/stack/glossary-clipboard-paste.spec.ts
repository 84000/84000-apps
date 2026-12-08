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

/** A clipboard event over a plain record, which jsdom's events lack. */
const clipboardEvent = (type: string, data: Record<string, string>) => {
  const event = new Event(type, { bubbles: true, cancelable: true });
  Object.defineProperty(event, 'clipboardData', {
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
  view.dom.dispatchEvent(clipboardEvent('copy', copied));
  view.dispatch(view.state.tr.setSelection(Selection.atEnd(view.state.doc)));
  return { view, copied };
};

const markupCount = (view: EditorView) =>
  JSON.stringify(view.state.doc.toJSON()).match(/"definitionMarkup"/g)
    ?.length ?? 0;

describe('pasting into a glossary definition', () => {
  it('pastes the copied word plain when the clipboard holds only text', () => {
    const { view } = copiedGod();
    view.dom.dispatchEvent(clipboardEvent('paste', { 'text/plain': 'god' }));
    expect(view.state.doc.textContent).toBe('A god of the sky.god');
    expect(markupCount(view)).toBe(1);
  });

  it('pastes the copied word as it was from the copied HTML', () => {
    const { view, copied } = copiedGod();
    view.dom.dispatchEvent(clipboardEvent('paste', { ...copied }));
    expect(view.state.doc.textContent).toBe('A god of the sky.god');
    expect(markupCount(view)).toBe(2);
  });
});
