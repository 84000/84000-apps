import type { DefinitionSource } from '@eightyfourthousand/data-access';

const LABELS: Record<DefinitionSource, string> = {
  standard: 'From the 84000 Glossary',
  work: 'In this text',
};

/** Says whose text the part of a glossary definition below it is. */
export const DefinitionSourceLabel = ({
  source,
}: {
  source: DefinitionSource;
}) => (
  <div
    className="text-muted-foreground text-xs font-medium"
    data-definition-source-label={source}
  >
    {LABELS[source]}
  </div>
);
