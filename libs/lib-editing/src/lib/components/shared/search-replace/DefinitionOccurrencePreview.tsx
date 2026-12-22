import type { DefinitionOccurrence } from './useDefinitionOccurrences';

/** Characters of the definition shown on either side of the occurrence. */
const CONTEXT = 80;

/**
 * An occurrence in a glossary definition, with the text around it. The results
 * list may not hold its entry, and marks no exact occurrence.
 */
export const DefinitionOccurrencePreview = ({
  occurrence: { text, start, end },
}: {
  occurrence: DefinitionOccurrence;
}) => {
  const from = Math.max(start - CONTEXT, 0);
  const to = Math.min(end + CONTEXT, text.length);
  return (
    <p
      className="mb-3 rounded-md border bg-muted/30 p-2 font-serif text-sm"
      data-definition-occurrence=""
    >
      {from > 0 && '…'}
      {text.slice(from, start)}
      <mark className="bg-highlight font-semibold text-foreground">
        {text.slice(start, end)}
      </mark>
      {text.slice(end, to)}
      {to < text.length && '…'}
    </p>
  );
};
