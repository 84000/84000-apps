'use client';

import {
  findHtmlTextOccurrences,
  type GlossaryDefinition,
} from '@eightyfourthousand/data-access';
import {
  getGlossaryDefinitions,
  type GraphQLClient,
  type ReplacedGlossaryDefinition,
} from '@eightyfourthousand/client-graphql';
import { useCallback, useEffect, useMemo, useState } from 'react';

/** An exact occurrence of the search text in a glossary definition. */
export type DefinitionOccurrence = {
  entry: GlossaryDefinition;
  /** The definition's text. */
  text: string;
  /** Where the occurrence sits in the text. */
  start: number;
  end: number;
};

type Loaded = {
  workUuid: string;
  /** Null when the read failed. */
  definitions: GlossaryDefinition[] | null;
};

/** Where the text occurs in one entry's definition. */
export const occurrencesInDefinition = (
  entry: GlossaryDefinition,
  searchText: string,
): DefinitionOccurrence[] => {
  const { text, occurrences } = findHtmlTextOccurrences(
    entry.definition,
    searchText,
  );
  return occurrences.map((range) => ({ entry, text, ...range }));
};

/**
 * Every occurrence of `searchText` in a work's glossary definitions. The
 * definitions are read once, when first `enabled`, and searched here, since
 * the search itself lists only some of the entries it finds.
 */
export const useDefinitionOccurrences = ({
  client,
  enabled,
  searchText,
  workUuid,
}: {
  client: GraphQLClient;
  enabled: boolean;
  searchText: string;
  workUuid?: string;
}) => {
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const current = loaded?.workUuid === workUuid ? loaded : null;

  const read = useCallback(
    async (uuid: string): Promise<Loaded> => ({
      workUuid: uuid,
      definitions: await getGlossaryDefinitions({ client, workUuid: uuid }),
    }),
    [client],
  );

  const needed = enabled && !!workUuid && !current;
  useEffect(() => {
    if (!needed || !workUuid) return;
    let active = true;
    void read(workUuid).then((answer) => {
      if (active) setLoaded(answer);
    });
    return () => {
      active = false;
    };
  }, [needed, read, workUuid]);

  /** Read the definitions again. */
  const reload = useCallback(async () => {
    if (workUuid) setLoaded(await read(workUuid));
  }, [read, workUuid]);

  /** Take in definitions as a replace left them. */
  const adopt = useCallback((entries: ReplacedGlossaryDefinition[]) => {
    const stored = new Map(entries.map((entry) => [entry.uuid, entry]));
    setLoaded(
      (before) =>
        before && {
          ...before,
          definitions:
            before.definitions?.flatMap((entry) => {
              const now = stored.get(entry.uuid);
              if (!now) return [entry];
              return now.definition
                ? [{ ...entry, definition: now.definition }]
                : [];
            }) ?? null,
        },
    );
  }, []);

  const definitions = enabled ? current?.definitions : null;
  const occurrences = useMemo(
    () =>
      (definitions ?? []).flatMap((entry) =>
        occurrencesInDefinition(entry, searchText),
      ),
    [definitions, searchText],
  );

  return {
    occurrences,
    loading: needed,
    failed: enabled && current?.definitions === null,
    reload,
    adopt,
  };
};
