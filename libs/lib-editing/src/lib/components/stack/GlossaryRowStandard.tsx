'use client';

import { GlossaryDefinition } from './GlossaryDefinition';

/**
 * An authority's standard definition in a glossary row, as readers get it
 * beside the entry's own: read-only, under a label that says whose it is.
 */
export const GlossaryRowStandard = ({
  definition,
}: {
  definition: string | null;
}) => (
  <div className="flex flex-col gap-1 py-2" data-glossary-row-standard="">
    <div className="text-muted-foreground text-xs font-medium">
      Standard definition
    </div>
    <GlossaryDefinition
      html={definition}
      empty="This authority has no standard definition."
    />
  </div>
);
