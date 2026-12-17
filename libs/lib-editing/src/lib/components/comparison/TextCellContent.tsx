import { cn } from '@eightyfourthousand/lib-utils';
import { ScriptText, type TextChanges } from './ScriptText';
import { hasTibetan } from './text-ranges';

/** Props for {@link TextCellContent}. */
export type TextCellContentProps = {
  text: string;
  marks?: string[];
  changes?: TextChanges;
};

/** A cell's text as a paragraph, its line breaks kept. */
export const TextCellContent = ({
  text,
  marks,
  changes,
}: TextCellContentProps) => (
  <p
    className={cn(
      'whitespace-pre-wrap break-words',
      hasTibetan(text) ? 'leading-8' : 'leading-relaxed',
    )}
  >
    <ScriptText text={text} marks={marks} changes={changes} />
  </p>
);
