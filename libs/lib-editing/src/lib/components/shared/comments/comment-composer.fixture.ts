import { act, fireEvent, screen } from '@testing-library/react';
import type { Editor } from '@tiptap/core';

import { mentionSuggestionPluginKey } from '../../editor/extensions/Mention/MentionSuggestion';

/**
 * Gives jsdom the layout calls ProseMirror makes to scroll the caret into
 * view. jsdom has no layout, so they answer empty.
 */
export const stubComposerLayout = () => {
  const rects = () => [] as unknown as DOMRectList;
  Range.prototype.getClientRects ??= rects;
  Range.prototype.getBoundingClientRect ??= () => new DOMRect();
  document.elementFromPoint ??= () => null;
};

/** A mounted composer's textbox and its editor, found by accessible name. */
export const findComposer = async (name: string | RegExp = /.*/) => {
  const box = await screen.findByRole('textbox', { name });
  const editor = (box as HTMLElement & { editor?: Editor }).editor;
  if (!editor) throw new Error('the textbox is not a composer');
  return { box, editor };
};

/**
 * Writes `text` at the end of a composer. Set through the editor rather than
 * typed: typing a contenteditable in jsdom is slow and depends on layout it
 * lacks, and the composer reads its document either way.
 */
export const writeInComposer = async (
  text: string,
  name: string | RegExp = /.*/,
) => {
  const { editor } = await findComposer(name);
  await act(async () => {
    editor.chain().focus('end').insertContent(text).run();
  });
};

/** Whether the composer's `@` list is open. */
export const mentionListOpen = (editor: Editor) =>
  !!mentionSuggestionPluginKey.getState(editor.state)?.active;

/** Presses Escape in a composer, as a person would. */
export const pressEscapeInComposer = async (name: string | RegExp = /.*/) => {
  const { box } = await findComposer(name);
  await act(async () => {
    fireEvent.keyDown(box, { key: 'Escape' });
  });
};
