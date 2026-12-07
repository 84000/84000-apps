import type { GraphQLClient } from '../graphql-client';
import { graphql } from '../generated';
import type { Toc } from '@eightyfourthousand/data-access';
import { tocFromGraphQL } from '../mappers';

graphql(`
  fragment TocEntryFields on TocEntry {
    uuid
    content
    label
    sort
    level
    section
  }
`);

graphql(`
  fragment TocEntryNested on TocEntry {
    ...TocEntryFields
    children {
      ...TocEntryFields
      children {
        ...TocEntryFields
        children {
          ...TocEntryFields
          children {
            ...TocEntryFields
            children {
              ...TocEntryFields
              children {
                ...TocEntryFields
                children {
                  ...TocEntryFields
                  children {
                    ...TocEntryFields
                    children {
                      ...TocEntryFields
                    }
                  }
                }
              }
            }
          }
        }
      }
    }
  }
`);

graphql(`
  fragment TocFields on Toc {
    frontMatter {
      ...TocEntryNested
    }
    body {
      ...TocEntryNested
    }
    backMatter {
      ...TocEntryNested
    }
  }
`);

const GET_WORK_WITH_TOC = graphql(`
  query GetWorkWithToc($uuid: ID!) {
    work(uuid: $uuid) {
      uuid
      toc {
        ...TocFields
      }
    }
  }
`);

/**
 * Get the table of contents for a translation work.
 */
export async function getTranslationToc({
  client,
  uuid,
}: {
  client: GraphQLClient;
  uuid: string;
}): Promise<Toc | undefined> {
  try {
    const response = await client.request(GET_WORK_WITH_TOC, { uuid });

    if (!response.work?.toc) {
      return undefined;
    }

    return tocFromGraphQL(response.work.toc);
  } catch (error) {
    console.error('Error fetching translation TOC:', error);
    return undefined;
  }
}
