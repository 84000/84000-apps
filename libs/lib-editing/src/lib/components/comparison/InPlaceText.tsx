import { Badge, Button } from '@eightyfourthousand/design-system/core';
import { cn } from '@eightyfourthousand/lib-utils';
import {
  CircleCheckIcon,
  CircleXIcon,
  PencilIcon,
  RotateCcwIcon,
} from 'lucide-react';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { textareaStyle } from './textarea-style';

/** The controls under the text: compact, close together, at the end. */
const ACTIONS_STYLE = '-me-2 flex justify-end';
const ACTION_STYLE = 'size-8';
/** Save and Cancel: their circled icons read small at the usual size. */
const DECIDE_STYLE = 'size-8 [&_svg]:size-5';

/** Props for {@link InPlaceText}. */
export type InPlaceTextProps = {
  /** The column's label, naming the text box and the controls. */
  label: string;
  /** The agent's text. */
  original: string;
  /** The user's text, when they have edited it. */
  text?: string;
  /** Called on every change; `undefined` restores the agent's text. */
  onChange: (text: string | undefined) => void;
  /** The text as the cell shows it. */
  children: (text: string) => ReactNode;
  /** Changes when the decisions are sent; an open box then closes as if saved. */
  sends?: number;
  /**
   * The label over the text (a cell's or an option's), if any. Edited shows
   * at the right end of its row, or in a row of its own when there is none.
   */
  heading?: ReactNode;
};

/**
 * Text the user can edit in place: Edit turns the text into a text box, with
 * Save and Cancel. The box writes through as the user types, so a box left
 * open when the user sends or moves on keeps its text as if saved; Cancel
 * puts back what was there when it opened. A saved text that differs from
 * the agent's is marked Edited, above the text, with a reset beside Edit.
 * While the box is open, the mark stays as it was when the box opened.
 */
export const InPlaceText = ({
  label,
  original,
  text,
  onChange,
  children,
  sends,
  heading,
}: InPlaceTextProps) => {
  // Set while the box is open, holding the edit it opened with, for Cancel.
  const [opened, setOpened] = useState<{ before?: string }>();
  const open = opened !== undefined;
  // Set when the box closes or a reset removes itself, to return focus to Edit.
  const refocus = useRef(false);
  const edit = useRef<HTMLButtonElement>(null);
  const shown = text ?? original;
  const edited = text !== undefined && text !== original;
  // While open, the text writes through as it is typed; the mark follows the
  // saved edit, the one the box opened with.
  const marked = opened
    ? opened.before !== undefined && opened.before !== original
    : edited;

  useEffect(() => {
    if (!open && refocus.current) {
      refocus.current = false;
      edit.current?.focus();
    }
  });

  const close = (keep: string | undefined) => {
    const next = keep === original ? undefined : keep;
    // Unchanged, the decision is left alone: a change would reset the send
    // status, or make a pending send's outcome stale.
    if (next !== text) onChange(next);
    refocus.current = true;
    setOpened(undefined);
  };

  // A send takes an open box's text as if saved: it is already written
  // through, so the box only closes (changing the decision would make the
  // send's outcome stale).
  const sendsSeen = useRef(sends);
  useEffect(() => {
    if (sends === sendsSeen.current) return;
    sendsSeen.current = sends;
    setOpened(undefined);
  }, [sends]);

  // A fragment, so the label keeps its spacing to the text in the parent.
  const top = (heading || marked) && (
    <div
      className={cn(
        'flex items-center justify-between gap-2',
        marked && 'mb-1.5',
      )}
    >
      {heading}
      {marked && (
        <Badge variant="outline" className="ms-auto px-2 py-0">
          Edited
        </Badge>
      )}
    </div>
  );

  if (opened) {
    return (
      <>
        {top}
        {/* mt-1 keeps the box's focus ring clear of a label just above it. */}
        <div className="mt-1 flex flex-col gap-2">
          <textarea
            aria-label={label}
            rows={3}
            autoFocus
            className={textareaStyle(shown)}
            value={shown}
            onChange={(event) => onChange(event.target.value)}
          />
          <div className={ACTIONS_STYLE}>
            <Button
              variant="ghost"
              size="icon"
              className={DECIDE_STYLE}
              aria-label="Save"
              onClick={() => close(text)}
            >
              {/* The colour on the icon outlasts the ghost hover's. */}
              <CircleCheckIcon className="text-success" />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              className={DECIDE_STYLE}
              aria-label="Cancel"
              onClick={() => close(opened.before)}
            >
              <CircleXIcon className="text-destructive" />
            </Button>
          </div>
        </div>
      </>
    );
  }

  return (
    <>
      {top}
      <div className="flex flex-col gap-1">
        {children(shown)}
        <div className={ACTIONS_STYLE}>
          <Button
            ref={edit}
            variant="ghost"
            size="icon"
            className={ACTION_STYLE}
            aria-label={`Edit ${label}`}
            onClick={() => setOpened({ before: text })}
          >
            <PencilIcon />
          </Button>
          {edited && (
            <Button
              variant="ghost"
              size="icon"
              className={ACTION_STYLE}
              aria-label={`Reset ${label}`}
              onClick={() => {
                onChange(undefined);
                refocus.current = true;
              }}
            >
              <RotateCcwIcon />
            </Button>
          )}
        </div>
      </div>
    </>
  );
};
