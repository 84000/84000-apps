import {
  isDefinitionSourceLabeled,
  splitDefinitionSources,
} from '@eightyfourthousand/data-access';
import { cn } from '@eightyfourthousand/lib-utils';

import { DefinitionSourceLabel } from './DefinitionSourceLabel';

/** A published definition, its parts labeled by source where they are marked. */
export const GlossaryDefinitionHtml = ({ html }: { html: string }) =>
  splitDefinitionSources(html).map(({ source, html: part }, index, parts) => {
    const labeled = isDefinitionSourceLabeled(source, parts[index - 1]?.source);
    return (
      <div key={index} className={labeled ? 'mt-4' : undefined}>
        {source && labeled && <DefinitionSourceLabel source={source} />}
        <div
          className={cn(
            'glossary-instance-definition',
            // The label sits close to the text it is about.
            labeled && 'mt-1 [&>:first-child]:mt-0',
          )}
          dangerouslySetInnerHTML={{ __html: part }}
        />
      </div>
    );
  });
