import { Fragment, useMemo } from 'react';
import {
  phraseRanges,
  splitByRanges,
  type TextRange,
  tibetanRuns,
} from './text-ranges';

/** Props for {@link ScriptText}. */
export type ScriptTextProps = {
  text: string;
  /** Phrases marked wherever they occur. */
  marks?: string[];
};

/**
 * Text from the agent, shown as text: phrases to mark are `<mark>`, and every
 * run of Tibetan script is set in the house Tibetan face.
 */
export const ScriptText = ({ text, marks }: ScriptTextProps) => {
  const marked = useMemo(() => phraseRanges(text, marks), [text, marks]);
  const runs = useMemo(() => tibetanRuns(text), [text]);

  const script = ({ start, end }: TextRange) =>
    splitByRanges(start, end, runs).map((piece) => {
      const part = text.slice(piece.start, piece.end);
      return piece.range ? (
        <span key={piece.start} lang="bo" className="font-tibetan text-[1.2em]">
          {part}
        </span>
      ) : (
        <Fragment key={piece.start}>{part}</Fragment>
      );
    });

  return (
    <>
      {splitByRanges(0, text.length, marked).map((piece) =>
        piece.range ? (
          <mark
            key={piece.start}
            className="rounded-sm bg-warning/30 text-inherit"
          >
            {script(piece)}
          </mark>
        ) : (
          <Fragment key={piece.start}>{script(piece)}</Fragment>
        ),
      )}
    </>
  );
};
