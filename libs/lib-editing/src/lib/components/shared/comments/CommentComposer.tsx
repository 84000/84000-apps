'use client';

import { Button } from '@eightyfourthousand/design-system';
import { EditorContent, useEditor } from '@tiptap/react';
import { useEffect, useMemo, useRef, useState } from 'react';

import { MentionAdvancedOverlay } from '../../editor/extensions/Mention/MentionAdvancedOverlay';
import { commentHtmlFromDoc } from './comment-codec';
import {
  buildCommentEditorExtensions,
  type CommentKeyHandlers,
} from './comment-editor-extensions';
import {
  editableCommentHtml,
  joinLegacyBlocks,
  splitLegacyBlocks,
} from './comment-html';
import { COMMENT_COMPOSER_ATTRIBUTE } from './selectors';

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
  const { body, legacy } = useMemo(
    () => splitLegacyBlocks(initialValue),
    [initialValue],
  );
  const initialContent = useMemo(() => editableCommentHtml(body), [body]);

  /** The body as it would be sent, and as it was when the editor opened. */
  const [html, setHtml] = useState('');
  const [initialHtml, setInitialHtml] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const handlers = useRef<CommentKeyHandlers>({ submit: () => undefined });
  const extensions = useMemo(
    () =>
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
            'min-h-14 outline-none [&_p]:mb-1.5 [&_p:last-child]:mb-0 [&_a]:break-all',
        },
      },
      onCreate: ({ editor: created }) => {
        const opened = commentHtmlFromDoc(created.state.doc);
        setInitialHtml(opened);
        setHtml(opened);
      },
      onUpdate: ({ editor: updated }) =>
        setHtml(commentHtmlFromDoc(updated.state.doc)),
    },
    [extensions],
  );

  const sendable = (current: string) => !!current && current !== initialHtml;

  const submit = async () => {
    if (!editor || editor.isDestroyed || saving) return;
    const current = commentHtmlFromDoc(editor.state.doc);
    if (!sendable(current)) return;
    setSaving(true);
    try {
      await onSubmit(joinLegacyBlocks(current, legacy));
    } finally {
      setSaving(false);
    }
  };

  // The keymap reads these when a key is pressed, so they stay current.
  useEffect(() => {
    handlers.current = { submit, cancel: onCancel };
  });

  return (
    <div
      className="mt-2"
      {...{ [COMMENT_COMPOSER_ATTRIBUTE]: '' }}
      // The mention list and its dialog are rendered from inside this
      // editor, so their events arrive here. A press on the list must not
      // take focus from the editor: typing right after a pick would land
      // nowhere, and in a popover the stack would take the keys.
      onMouseDown={(e) => {
        if ((e.target as Element).closest?.('[data-tippy-root]')) {
          e.preventDefault();
        }
      }}
    >
      <div
        className="border-input bg-background w-full rounded-md border px-2 py-1.5 text-xs shadow-xs focus-within:ring-1 focus-within:ring-ring cursor-text"
        onClick={(e) => {
          // The padding around the text is part of the box.
          if (e.target === e.currentTarget) editor?.commands.focus('end');
        }}
      >
        <EditorContent editor={editor} />
      </div>
      {editor && <MentionAdvancedOverlay editor={editor} />}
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
        <Button size="sm" onClick={submit} disabled={!sendable(html) || saving}>
          {submitLabel}
        </Button>
      </div>
    </div>
  );
};
