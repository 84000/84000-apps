import type { ReactNode } from 'react';
import type { ComparisonOption } from './comparison-set';
import { ScriptText } from './ScriptText';

/**
 * An option as text: its label when it has one, its text and its note. What
 * stands in for the label and text, such as the text open for editing, is
 * given the label to place.
 */
export const OptionText = ({
  option,
  textId,
  noteId,
  children,
}: {
  option: ComparisonOption;
  /** Ids for the text and note, so a control can name itself by them. */
  textId?: string;
  noteId?: string;
  /** Shown in place of the option's label and text. */
  children?: (label: ReactNode) => ReactNode;
}) => {
  const label = option.label && (
    <div className="text-xs font-semibold">
      <ScriptText text={option.label} />
    </div>
  );
  return (
    <div className="flex min-w-0 flex-1 flex-col">
      {!children && label}
      <div id={textId} className="whitespace-pre-wrap break-words">
        {children ? children(label) : <ScriptText text={option.text} />}
      </div>
      {option.note && (
        <p id={noteId} className="whitespace-pre-wrap text-sm text-darkgray">
          <ScriptText text={option.note} />
        </p>
      )}
    </div>
  );
};
