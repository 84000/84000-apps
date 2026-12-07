import type { Editor } from '@tiptap/core';

/** Pastes `text` at the selection as a clipboard with plain text and no HTML. */
export const pastePlainText = (editor: Editor, text: string) => {
  // jsdom has no ClipboardEvent.
  const event = new Event('paste', { bubbles: true, cancelable: true });
  Object.defineProperty(event, 'clipboardData', {
    value: {
      getData: (type: string) => (type === 'text/plain' ? text : ''),
      types: ['text/plain'],
    },
  });
  editor.view.dom.dispatchEvent(event);
};
