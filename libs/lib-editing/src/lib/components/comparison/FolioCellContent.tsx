import { MutedText } from '@eightyfourthousand/design-system/core';
import type { ReactNode } from 'react';
import type { CellText } from './use-folio-texts';

/** Props for {@link FolioCellContent}. */
export type FolioCellContentProps = {
  text: CellText;
  /** The loaded text, as the cell shows it. */
  children: (text: string) => ReactNode;
};

/** A folio cell's loaded Tibetan, or why it is not there yet or at all. */
export const FolioCellContent = ({ text, children }: FolioCellContentProps) => {
  switch (text.status) {
    case 'text':
      return children(text.text);
    case 'loading':
      return <MutedText role="status">Loading Tibetan…</MutedText>;
    case 'not-found':
      return (
        <p className="text-sm text-error">
          Source not found: <span>{text.reference}</span>
        </p>
      );
    case 'unavailable':
      return (
        <p className="text-sm text-error">
          Could not load the source: <span>{text.reference}</span>
        </p>
      );
  }
};
