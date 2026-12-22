'use client';

import { htmlToText } from '@eightyfourthousand/lib-utils';

import { DefinitionSourceLabel } from '../shared/glossary/DefinitionSourceLabel';
import { GlossaryDefinition } from './GlossaryDefinition';

/** Whether an authority has a standard definition to show. */
export const hasStandardText = (
  definition: string | null | undefined,
): definition is string => !!definition && !!htmlToText(definition);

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
    {hasStandardText(definition) && <DefinitionSourceLabel source="standard" />}
    <GlossaryDefinition
      html={definition}
      empty="This authority has no standard definition."
    />
  </div>
);
