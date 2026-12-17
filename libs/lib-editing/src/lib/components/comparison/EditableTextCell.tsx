import { Button } from '@eightyfourthousand/design-system/core';
import { PencilIcon } from 'lucide-react';
import { type ReactNode, useState } from 'react';
import { CellTextEditor } from './CellTextEditor';
import { ScriptText } from './ScriptText';

/** Props for {@link EditableTextCell}. */
export type EditableTextCellProps = {
  /** The column's label. */
  label: string;
  /** The agent's text. */
  original: string;
  /** The agent's text as the cell shows it. */
  children: ReactNode;
  /** The user's text, when they have edited it. */
  text?: string;
  onChange: (text: string | undefined) => void;
};

/**
 * A text cell in an editable column: the agent's text, and a control that
 * opens it for editing.
 */
export const EditableTextCell = ({
  label,
  original,
  children,
  text,
  onChange,
}: EditableTextCellProps) => {
  // Held: reopened on return to the page with an edit. Opened: just now.
  const [editor, setEditor] = useState<'closed' | 'held' | 'opened'>(
    text === undefined ? 'closed' : 'held',
  );
  return (
    <div className="flex flex-col gap-2">
      {children}
      {editor !== 'closed' ? (
        <CellTextEditor
          label={label}
          original={original}
          text={text}
          onChange={onChange}
          autoFocus={editor === 'opened'}
        />
      ) : (
        <Button
          variant="ghost"
          size="xs"
          className="-ms-2.5 self-start"
          onClick={() => setEditor('opened')}
        >
          <PencilIcon />
          Edit <ScriptText text={label} />
        </Button>
      )}
    </div>
  );
};
