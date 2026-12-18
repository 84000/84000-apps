import { cn } from '@eightyfourthousand/lib-utils';
import { ScriptText } from './ScriptText';
import { hasTibetan } from './text-ranges';

/** Props for {@link TextCellContent}. */
export type TextCellContentProps = {
  text: string;
  marks?: string[];
};

/** A cell's text as a paragraph, its line breaks kept. */
export const TextCellContent = ({ text, marks }: TextCellContentProps) => (
  <p
    className={cn(
      'whitespace-pre-wrap break-words',
      hasTibetan(text) ? 'leading-8' : 'leading-relaxed',
    )}
  >
    <ScriptText text={text} marks={marks} />
  </p>
);
