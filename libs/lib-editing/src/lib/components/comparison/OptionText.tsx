import { MutedText } from '@eightyfourthousand/design-system/core';
import type { ComparisonOption } from './comparison-set';
import { ScriptText } from './ScriptText';

/** An option as text: its label when it has one, its text and its note. */
export const OptionText = ({
  option,
  textId,
  noteId,
}: {
  option: ComparisonOption;
  /** Ids for the text and note, so a control can name itself by them. */
  textId?: string;
  noteId?: string;
}) => (
  <div className="flex min-w-0 flex-col">
    {option.label && (
      <div className="text-xs font-semibold">
        <ScriptText text={option.label} />
      </div>
    )}
    <div id={textId} className="whitespace-pre-wrap break-words">
      <ScriptText text={option.text} />
    </div>
    {option.note && (
      <MutedText id={noteId} className="whitespace-pre-wrap">
        <ScriptText text={option.note} />
      </MutedText>
    )}
  </div>
);
