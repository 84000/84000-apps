'use client';

import { Button } from '@eightyfourthousand/design-system';
import { cn } from '@eightyfourthousand/lib-utils';
import { EditorContent, useEditor } from '@tiptap/react';
import { useEffect, useMemo, useRef, useState } from 'react';

import { MentionAdvancedOverlay } from '../../editor/extensions/Mention/MentionAdvancedOverlay';
import { commentHtmlFromDoc, mentionsAreLabelled } from './comment-codec';
import {
  buildCommentEditorExtensions,
  type CommentKeyHandlers,
} from './comment-editor-extensions';
import {
  editableCommentHtml,
  joinLegacyBlocks,
  splitLegacyBlocks,
} from './comment-html';
import {
  COMMENT_COMPOSER_ATTRIBUTE,
  COMMENT_COMPOSER_POPUP_ATTRIBUTE,
} from './selectors';

/**
 * The box every comment write goes through — a reply, an edit, and the first
 * comment of a thread.
 *
 * HTML in, HTML out: a small editor holding paragraphs, line breaks and the
 * editor's own mentions, authored with `@`. Enter starts a paragraph,
 * Shift+Enter breaks a line, Cmd/Ctrl+Enter sends and Escape cancels. A hidden
 * legacy block in the body is kept out of the editor and written back last.
 */
export const CommentComposer = ({
  initialValue = '',
  placeholder = 'Reply…',
  submitLabel = 'Reply',
  autoFocus = false,
  onSubmit,
  onCancel,
}: {
  /** The comment as stored: an HTML fragment. */
  initialValue?: string;
  placeholder?: string;
  submitLabel?: string;
  autoFocus?: boolean;
  /** Called with an HTML fragment. */
  onSubmit: (content: string) => Promise<void> | void;
  onCancel?: () => void;
}) => {
  // Read once, with the editor: a later `initialValue` does not reach the
  // text being edited, so it must not reach the block saved with it either.
  const [{ legacy, initialContent }] = useState(() => {
    const { body, legacy } = splitLegacyBlocks(initialValue);
    return { legacy, initialContent: editableCommentHtml(body) };
  });

  /** The body as it would be sent, and as it was when the editor opened. */
  const [html, setHtml] = useState('');
  const [initialHtml, setInitialHtml] = useState<string | null>(null);
  /** False while a mention has no label: it would not survive the save. */
  const [labelled, setLabelled] = useState(true);
  const [saving, setSaving] = useState(false);
  // `locked` is set and read synchronously, so a second send during the first
  // is refused and the text holds still until the first lands.
  const handlers = useRef<CommentKeyHandlers>({ submit: () => undefined });
  const extensions = useMemo(
    () =>
      // eslint-disable-next-line react-hooks/refs -- the keymap reads the ref only when a key is pressed
      buildCommentEditorExtensions({
        placeholder,
        handlers: () => handlers.current,
      }),
    [placeholder],
  );

  const editor = useEditor(
    {
      extensions,
      content: initialContent,
      immediatelyRender: false,
      autofocus: autoFocus ? 'end' : false,
      editorProps: {
        attributes: {
          role: 'textbox',
          'aria-multiline': 'true',
          'aria-label': placeholder,
          class:
            'min-h-14 outline-none [&_p]:mb-1.5 [&_p:last-of-type]:mb-0 [&_a]:break-all',
        },
      },
      onCreate: ({ editor: created }) => {
        const opened = commentHtmlFromDoc(created.state.doc);
        setInitialHtml(opened);
        setHtml(opened);
        setLabelled(mentionsAreLabelled(created.state.doc));
      },
      onUpdate: ({ editor: updated }) => {
        setHtml(commentHtmlFromDoc(updated.state.doc));
        setLabelled(mentionsAreLabelled(updated.state.doc));
      },
    },
    [extensions],
  );

  const sendable = (current: string) => !!current && current !== initialHtml;

  const submit = async () => {
    if (!editor || editor.isDestroyed || handlers.current.locked) return;
    const current = commentHtmlFromDoc(editor.state.doc);
    if (!sendable(current) || !mentionsAreLabelled(editor.state.doc)) return;
    handlers.current.locked = true;
    setSaving(true);
    try {
      await onSubmit(joinLegacyBlocks(current, legacy));
    } finally {
      handlers.current.locked = false;
      setSaving(false);
    }
  };

  // The keymap reads these when a key is pressed, so they stay current.
  useEffect(() => {
    handlers.current.submit = submit;
    handlers.current.cancel = onCancel;
  });

  return (
    <div
      className="mt-2"
      {...{ [COMMENT_COMPOSER_ATTRIBUTE]: '' }}
      // The mention list and its dialog are rendered from inside this
      // editor, so their events arrive here. A press on a list item or button
      // must not take focus from the editor (typing right after a pick would
      // land nowhere), while clicks on the scrollbar stay unhandled.
      onMouseDown={(e) => {
        if (
          (e.target as Element).closest?.(
            '[data-tippy-root] button, [data-tippy-root] .cursor-pointer',
          )
        ) {
          e.preventDefault();
        }
      }}
    >
      <div
        className={cn(
          'border-input bg-background w-full rounded-md border px-2 py-1.5 text-xs shadow-xs focus-within:ring-1 focus-within:ring-ring cursor-text',
          saving && 'opacity-60',
        )}
        aria-busy={saving}
        onClick={(e) => {
          // The padding around the text is part of the box.
          if (e.target === e.currentTarget) editor?.commands.focus('end');
        }}
      >
        <EditorContent editor={editor} />
      </div>
      {editor && (
        <MentionAdvancedOverlay
          editor={editor}
          dataAttributes={{ [COMMENT_COMPOSER_POPUP_ATTRIBUTE]: '' }}
        />
      )}
      <div className="flex justify-end gap-1 mt-1">
        {onCancel && (
          <Button
            size="sm"
            variant="ghost"
            onClick={onCancel}
            disabled={saving}
          >
            Cancel
          </Button>
        )}
        <Button
          size="sm"
          onClick={submit}
          disabled={!sendable(html) || !labelled || saving}
        >
          {submitLabel}
        </Button>
      </div>
    </div>
  );
};
