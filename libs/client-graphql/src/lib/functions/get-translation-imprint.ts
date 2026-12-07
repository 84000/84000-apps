import type { GraphQLClient } from '../graphql-client';
import { graphql } from '../generated';
import type { Imprint } from '@eightyfourthousand/data-access';
import { imprintFromGraphQL } from '../mappers';

graphql(`
  fragment LicenseFields on License {
    name
    link
    description
  }
`);

graphql(`
  fragment TitlesByLanguageFields on TitlesByLanguage {
    tibetan
    english
    wylie
    sanskrit
  }
`);

graphql(`
  fragment ImprintFields on Imprint {
    toh
    section
    version
    restriction
    publishYear
    tibetanAuthors
    isAuthorContested
    sourceDescription
    publisherStatement
    tibetanTranslators
    license {
      ...LicenseFields
    }
    mainTitles {
      ...TitlesByLanguageFields
    }
    longTitles {
      ...TitlesByLanguageFields
    }
    subtitles {
      ...TitlesByLanguageFields
    }
  }
`);

const GET_WORK_WITH_IMPRINT = graphql(`
  query GetWorkWithImprint($uuid: ID!, $toh: String) {
    work(uuid: $uuid, toh: $toh) {
      uuid
      imprint {
        ...ImprintFields
      }
    }
  }
`);

/**
 * Get the imprint for a translation work.
 */
export async function getTranslationImprint({
  client,
  uuid,
  toh,
}: {
  client: GraphQLClient;
  uuid: string;
  toh: string;
}): Promise<Imprint | undefined> {
  try {
    const response = await client.request(GET_WORK_WITH_IMPRINT, { uuid, toh });

    if (!response.work?.imprint) {
      return undefined;
    }

    return imprintFromGraphQL(response.work.imprint, response.work.uuid);
  } catch (error) {
    console.error('Error fetching translation imprint:', error);
    return undefined;
  }
}
