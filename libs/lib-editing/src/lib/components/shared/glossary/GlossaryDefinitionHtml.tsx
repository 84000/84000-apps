import {
  isDefinitionSourceLabeled,
  splitDefinitionSources,
} from '@eightyfourthousand/data-access';

import { DefinitionSourceLabel } from './DefinitionSourceLabel';

/** A published definition, its parts labeled by source where they are marked. */
export const GlossaryDefinitionHtml = ({ html }: { html: string }) =>
  splitDefinitionSources(html).map((part, index, parts) => (
    <div key={index} className={index ? 'mt-3' : undefined}>
      {part.source &&
        isDefinitionSourceLabeled(part.source, parts[index - 1]?.source) && (
          <DefinitionSourceLabel source={part.source} />
        )}
      <div
        className="glossary-instance-definition"
        dangerouslySetInnerHTML={{ __html: part.html }}
      />
    </div>
  ));
