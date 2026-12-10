'use client';

import { Button } from '@eightyfourthousand/design-system';
import type {
  CommentMention,
  CommentMentionInput,
} from '@eightyfourthousand/data-access';
import { AtSignIcon } from 'lucide-react';
import { useMemo, useState } from 'react';
import { commentHtmlFromText, commentTextFromHtml } from './comment-html';
import {
  mentionDrafts,
  mentionInput,
  sameMentions,
  type CommentMentionDraft,
} from './comment-mentions';
import { CommentMentionList } from './CommentMentionList';
import { MentionWorkDialog } from './MentionWorkDialog';

/**
 * The box every comment write goes through — a reply, an edit, and the first
 * comment of a thread.
 *
 * HTML in, HTML out. A textarea cannot show markup, so it works in text and
 * converts at the edges; keeping the contract in HTML is what lets a richer
 * editing surface replace the inside of this without touching its callers.
 * Mentions of works sit beside the text, and a comment may be only mentions.
 */
export const CommentComposer = ({
  initialValue = '',
  initialMentions,
  placeholder = 'Reply…',
  submitLabel = 'Reply',
  autoFocus = false,
  onSubmit,
  onCancel,
}: {
  /** The comment as stored: an HTML fragment. */
  initialValue?: string;
  /** The comment's mentions, when editing one. */
  initialMentions?: readonly CommentMention[];
  placeholder?: string;
  submitLabel?: string;
  autoFocus?: boolean;
  /**
   * Called with an HTML fragment and, when they changed, the mentions in
   * order. A rejection keeps the draft and shows its message.
   */
  onSubmit: (
    content: string,
    mentions?: CommentMentionInput[],
  ) => Promise<void> | void;
  onCancel?: () => void;
}) => {
  const initialText = useMemo(
    () => commentTextFromHtml(initialValue),
    [initialValue],
  );
  const initialDrafts = useMemo(
    () => mentionDrafts(initialMentions),
    [initialMentions],
  );
  const [value, setValue] = useState(initialText);
  const [mentions, setMentions] = useState(initialDrafts);
  const [picking, setPicking] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string>();

  const trimmed = value.trim();
  const empty = !trimmed && mentions.length === 0;
  const mentionsChanged = !sameMentions(mentions, initialDrafts);
  const unchanged = trimmed === initialText && !mentionsChanged;

  const submit = async () => {
    if (empty || unchanged || saving) return;
    setSaving(true);
    setError(undefined);
    try {
      // Unchanged mentions are not sent, so an edit of the text alone leaves
      // the stored ones exactly as they are.
      await onSubmit(
        commentHtmlFromText(trimmed),
        mentionsChanged ? mentions.map(mentionInput) : undefined,
      );
      setValue(initialText);
      setMentions(initialDrafts);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save the comment.');
    } finally {
      setSaving(false);
    }
  };

  const addMention = (mention: CommentMentionDraft) =>
    setMentions((current) => [...current, mention]);

  return (
    <div className="mt-2">
      <textarea
        className="border-input bg-background placeholder:text-muted-foreground w-full rounded-md border px-2 py-1.5 text-xs shadow-xs focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring min-h-16 resize-y"
        placeholder={placeholder}
        value={value}
        autoFocus={autoFocus}
        disabled={saving}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => {
          // Enter alone inserts a newline: a comment is prose, and losing a
          // paragraph break is worse than one extra key for sending.
          if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
            e.preventDefault();
            submit();
          }
          if (e.key === 'Escape' && onCancel) {
            e.preventDefault();
            onCancel();
          }
        }}
      />
      {/* Named apart from a saved comment's "Mentions", which this draft
      list must not be mistaken for. */}
      <CommentMentionList
        mentions={mentions}
        label="Works to mention"
        onRemove={(index) =>
          setMentions((current) => current.filter((_, i) => i !== index))
        }
      />
      {error && (
        <p role="alert" className="mt-1 text-xs text-destructive">
          {error}
        </p>
      )}
      <div className="flex justify-between gap-1 mt-1">
        <Button
          size="icon"
          variant="ghost"
          aria-label="Mention a work"
          title="Mention a work"
          disabled={saving}
          onClick={() => setPicking(true)}
        >
          <AtSignIcon />
        </Button>
        <div className="flex gap-1">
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
            disabled={empty || unchanged || saving}
          >
            {submitLabel}
          </Button>
        </div>
      </div>
      {/* Mounted only while open, so each opening starts blank. */}
      {picking && (
        <MentionWorkDialog open onOpenChange={setPicking} onAdd={addMention} />
      )}
    </div>
  );
};
