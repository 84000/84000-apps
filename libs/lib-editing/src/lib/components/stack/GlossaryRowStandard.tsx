'use client';

import { DefinitionSourceLabel } from '../shared/glossary/DefinitionSourceLabel';
import { GlossaryDefinition } from './GlossaryDefinition';
import { hasDefinitionText } from './glossary-row-layout';

/**
 * An authority's standard definition in a glossary row, as readers get it
 * beside the entry's own: read-only, under the label readers see.
 */
export const GlossaryRowStandard = ({
  definition,
}: {
  definition: string | null;
}) => (
  <div className="flex flex-col gap-1 py-2" data-glossary-row-standard="">
    {hasDefinitionText(definition) && (
      <DefinitionSourceLabel source="standard" />
    )}
    <GlossaryDefinition
      html={definition}
      empty="This authority has no standard definition."
    />
  </div>
);
