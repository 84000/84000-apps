import { Fragment, useMemo } from 'react';
import {
  phraseRanges,
  splitByRanges,
  type TextRange,
  tibetanRuns,
} from './text-ranges';

/** Text removed from, or added to, a text compared with another. */
export type TextChanges = { kind: 'removed' | 'added'; ranges: TextRange[] };

/** Props for {@link ScriptText}. */
export type ScriptTextProps = {
  text: string;
  /** Phrases marked wherever they occur. */
  marks?: string[];
  /** Ranges shown as removed (struck through) or added (underlined). */
  changes?: TextChanges;
};

const CHANGE = {
  removed: {
    Element: 'del',
    className:
      'rounded-sm bg-destructive/15 line-through decoration-destructive',
  },
  added: {
    Element: 'ins',
    className:
      'rounded-sm bg-success/25 underline decoration-success underline-offset-2',
  },
} as const;

/**
 * Text from the agent, shown as text: changes are `<del>` or `<ins>`, phrases
 * to mark are `<mark>`, and every run of Tibetan script is set in the house
 * Tibetan face.
 */
export const ScriptText = ({ text, marks, changes }: ScriptTextProps) => {
  const marked = useMemo(() => phraseRanges(text, marks), [text, marks]);
  const runs = useMemo(() => tibetanRuns(text), [text]);

  const script = ({ start, end }: TextRange) =>
    splitByRanges(start, end, runs).map((piece) => {
      const part = text.slice(piece.start, piece.end);
      return piece.range ? (
        <span
          key={piece.start}
          lang="bo"
          className="font-tibetan text-[1.2em] font-normal"
        >
          {part}
        </span>
      ) : (
        <Fragment key={piece.start}>{part}</Fragment>
      );
    });

  const mark = ({ start, end }: TextRange) =>
    splitByRanges(start, end, marked).map((piece) =>
      piece.range ? (
        <mark
          key={piece.start}
          className="rounded-sm bg-highlight text-inherit"
        >
          {script(piece)}
        </mark>
      ) : (
        <Fragment key={piece.start}>{script(piece)}</Fragment>
      ),
    );

  const change = changes && CHANGE[changes.kind];
  return (
    <>
      {splitByRanges(0, text.length, changes?.ranges ?? []).map((piece) =>
        change && piece.range ? (
          <change.Element key={piece.start} className={change.className}>
            {mark(piece)}
          </change.Element>
        ) : (
          <Fragment key={piece.start}>{mark(piece)}</Fragment>
        ),
      )}
    </>
  );
};
