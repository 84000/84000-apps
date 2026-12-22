import { readKeyset } from '../../read/paging';
import type { DataClient } from '../../types';

/** An entry's own definition, as stored. */
export type GlossaryDefinition = {
  /** The entry's root uuid. */
  uuid: string;
  /** The entry's main name. */
  name: string;
  definition: string;
};

type DefinitionRow = {
  uuid: string;
  definition: string;
  names: { content: string } | null;
  glossary_edges: { parent_uuid: string }[];
};

/** Names in the glossary's order. */
const collator = new Intl.Collator('en-US', { ignorePunctuation: true });

/**
 * The stored definition of every entry of a work's draft glossary that has
 * one, whether or not the entry shows it, ordered by name. Null when the read
 * fails.
 */
export const getWorkGlossaryDefinitions = async ({
  client,
  workUuid,
}: {
  client: DataClient;
  workUuid: string;
}): Promise<GlossaryDefinition[] | null> => {
  try {
    const rows = await readKeyset<DefinitionRow>({
      build: () =>
        client
          .from('glossaries')
          .select(
            'uuid,definition,names!glossaries_name_uuid_fkey(content),glossary_edges!glossary_edges_child_uuid_fkey(parent_uuid)',
          )
          .eq('work_uuid', workUuid)
          .not('definition', 'is', null),
      idColumn: 'uuid',
      what: 'glossary definitions',
    });
    return (
      rows
        // An entry is the row that is its own parent; the others are its names.
        .filter((row) =>
          row.glossary_edges.some((edge) => edge.parent_uuid === row.uuid),
        )
        .map(({ uuid, definition, names }) => ({
          uuid,
          name: names?.content ?? '',
          definition,
        }))
        .sort(
          (a, b) =>
            collator.compare(a.name, b.name) || a.uuid.localeCompare(b.uuid),
        )
    );
  } catch (error) {
    console.error(`Error reading glossary definitions of ${workUuid}:`, error);
    return null;
  }
};
