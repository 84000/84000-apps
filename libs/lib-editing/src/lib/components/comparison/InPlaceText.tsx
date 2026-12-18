import { Badge, Button } from '@eightyfourthousand/design-system/core';
import { PencilIcon, RotateCcwIcon } from 'lucide-react';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { textareaStyle } from './textarea-style';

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
};

/**
 * Text the user can edit in place: Edit turns the text into a text box, with
 * Save and Cancel. The box writes through as the user types, so a box left
 * open when the user sends or moves on keeps its text as if saved; Cancel
 * puts back what was there when it opened. A saved text that differs from
 * the agent's is marked Edited, with a reset.
 */
export const InPlaceText = ({
  label,
  original,
  text,
  onChange,
  children,
  sends,
}: InPlaceTextProps) => {
  const [open, setOpen] = useState(false);
  // The edit when the box opened, for Cancel.
  const before = useRef<string | undefined>(undefined);
  // Set when the box closes or a reset removes itself, to return focus to Edit.
  const refocus = useRef(false);
  const edit = useRef<HTMLButtonElement>(null);
  const shown = text ?? original;
  const edited = text !== undefined && text !== original;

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
    setOpen(false);
  };

  // A send takes an open box's text as if saved: it is already written
  // through, so the box only closes (changing the decision would make the
  // send's outcome stale).
  const sendsSeen = useRef(sends);
  useEffect(() => {
    if (sends === sendsSeen.current) return;
    sendsSeen.current = sends;
    setOpen(false);
  }, [sends]);

  if (open) {
    return (
      // mt-1 keeps the box's focus ring clear of a label just above it.
      <div className="mt-1 flex flex-col gap-2">
        <textarea
          aria-label={label}
          rows={3}
          autoFocus
          className={textareaStyle(shown)}
          value={shown}
          onChange={(event) => onChange(event.target.value)}
        />
        <div className="flex gap-2">
          <Button size="sm" onClick={() => close(text)}>
            Save
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => close(before.current)}
          >
            Cancel
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-1">
      {children(shown)}
      <div className="-ms-3 flex items-center gap-1">
        <Button
          ref={edit}
          variant="ghost"
          size="icon"
          aria-label={`Edit ${label}`}
          onClick={() => {
            before.current = text;
            setOpen(true);
          }}
        >
          <PencilIcon />
        </Button>
        {edited && <Badge variant="outline">Edited</Badge>}
        {edited && (
          <Button
            variant="ghost"
            size="icon"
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
  );
};
