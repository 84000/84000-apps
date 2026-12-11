import { Editor, Extension, type Extensions } from '@tiptap/core';
import { Placeholder } from '@tiptap/extensions';
import { Plugin } from '@tiptap/pm/state';
import { exitSuggestion } from '@tiptap/suggestion';

import { mentionSuggestionPluginKey } from '../../editor/extensions/Mention/MentionSuggestion';
import { withMentionAuthoring } from '../../stack/mention-authoring';
import { buildCommentSchemaExtensions } from './comment-codec';

/** What the composer's keys do, read when the key is pressed. */
export interface CommentKeyHandlers {
  /** Cmd/Ctrl+Enter. */
  submit: () => void;
  /** Escape; absent when the composer cannot be cancelled. */
  cancel?: () => void;
  /** While true, the text cannot change: a send is in flight. */
  locked?: boolean;
}

/**
 * Closes the `@` list of the composer a key event came from, if one is open.
 *
 * For a popover or dialog hosting a composer: Radix sees Escape first, and
 * once it prevents the key's default the editor never gets it. So the host
 * closes the list itself and keeps open, or lets Radix close it, which is
 * the same as cancelling.
 */
export const closeComposerMentionList = (event: Event): boolean => {
  const dom =
    event.target instanceof Element
      ? event.target.closest('.ProseMirror')
      : null;
  const editor = (dom as { editor?: Editor } | null)?.editor;
  if (
    !editor ||
    editor.isDestroyed ||
    !mentionSuggestionPluginKey.getState(editor.state)?.active
  ) {
    return false;
  }
  exitSuggestion(editor.view, mentionSuggestionPluginKey);
  return true;
};

/**
 * Cmd/Ctrl+Enter sends and Escape cancels, unless the mention list is open,
 * which keeps those keys for itself. Above the hard break's priority, which
 * also claims Mod-Enter. Home and End reach a paragraph's ends past a mention.
 */
const commentKeymap = (handlers: () => CommentKeyHandlers) =>
  Extension.create({
    name: 'commentKeymap',
    priority: 200,
    // Holds the text still while a send is in flight, without turning the
    // box read-only, so it keeps looking like the draft it is.
    addProseMirrorPlugins() {
      return [
        new Plugin({
          filterTransaction: (tr) => !tr.docChanged || !handlers().locked,
        }),
      ];
    },
    addKeyboardShortcuts() {
      const listOpen = () =>
        !!mentionSuggestionPluginKey.getState(this.editor.state)?.active;
      // Chrome's Home and End stop short on a line holding a mention (an
      // uneditable inline node), so there they go to the paragraph's ends.
      const inParagraphWithMention = () => {
        const { $from } = this.editor.state.selection;
        let found = false;
        $from.parent.forEach((child) => {
          if (child.type.name === 'mention') found = true;
        });
        return found;
      };
      return {
        Home: () =>
          inParagraphWithMention() &&
          this.editor.commands.selectTextblockStart(),
        End: () =>
          inParagraphWithMention() && this.editor.commands.selectTextblockEnd(),
        'Mod-Enter': () => {
          if (listOpen()) return false;
          handlers().submit();
          return true;
        },
        Escape: () => {
          const { cancel } = handlers();
          if (listOpen() || !cancel) return false;
          cancel();
          return true;
        },
      };
    },
  });

/**
 * A comment composer's editor: the comment schema with `@` mention authoring,
 * a placeholder, and the send and cancel keys.
 */
export const buildCommentEditorExtensions = ({
  placeholder,
  handlers,
}: {
  placeholder: string;
  handlers: () => CommentKeyHandlers;
}): Extensions => [
  ...withMentionAuthoring(buildCommentSchemaExtensions()),
  Placeholder.configure({
    placeholder,
    emptyEditorClass: 'is-editor-empty before:text-muted-foreground',
  }),
  commentKeymap(handlers),
];
