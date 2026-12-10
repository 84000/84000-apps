import type { ReactNode } from 'react';
import type { HighlightRange } from './highlight';
import { markClassName } from './highlight';

/** `text` with each range marked; the one starting at `activeStart` is ringed. */
export const renderRanges = (
  text: string,
  ranges: HighlightRange[],
  activeStart?: number,
): ReactNode => {
  if (ranges.length === 0) {
    return text;
  }

  const nodes: ReactNode[] = [];
  let lastIndex = 0;
  ranges.forEach(({ start, end }) => {
    if (start > lastIndex) {
      nodes.push(text.slice(lastIndex, start));
    }
    nodes.push(
      <mark key={start} className={markClassName(start === activeStart)}>
        {text.slice(start, end)}
      </mark>,
    );
    lastIndex = end;
  });
  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex));
  }

  return nodes;
};
