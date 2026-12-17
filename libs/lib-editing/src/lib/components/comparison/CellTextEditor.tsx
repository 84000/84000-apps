import { Badge, Button, Label } from '@eightyfourthousand/design-system/core';
import { useId, useRef } from 'react';
import { ScriptText } from './ScriptText';
import { textareaStyle } from './textarea-style';

/** Props for {@link CellTextEditor}. */
export type CellTextEditorProps = {
  /** The column's label, naming the text box. */
  label: string;
  /** The agent's text. */
  original: string;
  /** The user's text, when they have edited it. */
  text?: string;
  onChange: (text: string | undefined) => void;
  /** Focuses the text area when it appears. */
  autoFocus?: boolean;
};

/** A cell's text, editable, with a reset to the agent's text. */
export const CellTextEditor = ({
  label,
  original,
  text,
  onChange,
  autoFocus,
}: CellTextEditorProps) => {
  const id = useId();
  const field = useRef<HTMLTextAreaElement>(null);
  const edited = text !== undefined && text !== original;
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center gap-2">
        <Label htmlFor={id} className="text-xs font-semibold">
          <ScriptText text={label} />
        </Label>
        {edited && <Badge variant="outline">Edited</Badge>}
        {edited && (
          <Button
            variant="ghost"
            size="xs"
            className="-me-2.5 ms-auto"
            onClick={() => {
              onChange(undefined);
              field.current?.focus();
            }}
          >
            Reset <ScriptText text={label} />
          </Button>
        )}
      </div>
      <textarea
        ref={field}
        id={id}
        rows={3}
        autoFocus={autoFocus}
        className={textareaStyle(text ?? original)}
        value={text ?? original}
        onChange={(event) => onChange(event.target.value)}
      />
    </div>
  );
};
