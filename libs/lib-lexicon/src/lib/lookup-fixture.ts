import type { SupabaseClient } from '@supabase/supabase-js';

export type FakeEntry = {
  headword: string;
  normalized?: string;
  definition?: string;
  keys?: string[];
  equivalents?: { language: 'sa' | 'en'; term: string }[];
};
export type FakeDictionary = {
  slug: string;
  language: 'bo' | 'sa';
  citation?: string;
  /** English when not given. */
  definitions?: ('sa' | 'en')[];
  entries: FakeEntry[];
};
type Row = Record<string, unknown>;

/** Every stored table, each row holding the rows the lookup joins to it. */
const tablesOf = (dictionaries: FakeDictionary[], version: string) => {
  const sources = dictionaries.map((dictionary) => ({
    uuid: `${dictionary.slug}-${version}`,
    slug: dictionary.slug,
    title: `The ${dictionary.slug}`,
    citation: dictionary.citation ?? null,
    license_note: `The license of ${dictionary.slug}`,
    permission: 'editor.read',
    headword_language: dictionary.language,
    definition_languages: dictionary.definitions ?? ['en'],
    machine_generated: false,
    entries: dictionary.entries.map((entry, position) => ({
      source_uuid: `${dictionary.slug}-${version}`,
      position,
      headword: entry.headword,
      headword_normalized: entry.normalized ?? entry.headword,
      definition_text: entry.definition ?? 'a meaning',
      keys: entry.keys ?? [],
      equivalents: (entry.equivalents ?? []).map((equivalent, i) => ({
        position: i,
        language: equivalent.language,
        term: equivalent.term,
        term_normalized: equivalent.term.toLowerCase(),
      })),
    })),
  }));
  const entries = sources.flatMap((source) =>
    source.entries.map((entry) => ({ ...entry, sources: source })),
  );
  const child = (entry: (typeof entries)[number], position: number) => ({
    source_uuid: entry.source_uuid,
    entry_position: entry.position,
    position,
  });
  return {
    sources: sources as Row[],
    entries: entries as Row[],
    lookup_keys: entries.flatMap((entry) =>
      entry.keys.map((key, i) => ({
        ...child(entry, i),
        key: `${key} as printed`,
        key_normalized: key,
      })),
    ) as Row[],
    equivalents: entries.flatMap((entry) =>
      entry.equivalents.map((equivalent) => ({
        ...equivalent,
        ...child(entry, equivalent.position),
      })),
    ) as Row[],
  };
};

const at = (row: Row, path: string): unknown =>
  path
    .split('.')
    .reduce<unknown>((value, key) => (value as Row | null)?.[key], row);

/**
 * A client whose `lexicon` holds these dictionaries, answering at most 1,000
 * rows a request as the API does. `requests` names what each request read.
 * `versionAt` renames the sources' uuids, as an import does, from a request on.
 */
export const fakeDictionaries = (
  dictionaries: FakeDictionary[],
  versionAt: (request: number) => string = () => 'v1',
) => {
  const requests: string[] = [];
  const from = (
    table: 'sources' | 'entries' | 'lookup_keys' | 'equivalents',
  ) => {
    const filters: ((row: Row) => boolean)[] = [];
    let nested: unknown[] | undefined;
    const order: string[] = [];
    let ascending = true;
    let window = [0, 999];
    const keep = (test: (row: Row) => boolean) => {
      filters.push(test);
      return query;
    };
    const query = {
      select: () => query,
      eq: (column: string, value: unknown) =>
        keep((row) => at(row, column) === value),
      in: (column: string, values: unknown[]) => {
        if (table === 'sources') {
          nested = values;
          return query;
        }
        return keep((row) => values.includes(at(row, column)));
      },
      filter: (column: string, _in: string, list: string) => {
        const values = JSON.parse(`[${list.slice(1, -1)}]`);
        return keep((row) => values.includes(at(row, column)));
      },
      gte: (column: string, value: string | number) =>
        keep((row) => (at(row, column) as string | number) >= value),
      lt: (column: string, value: string | number) =>
        keep((row) => (at(row, column) as string | number) < value),
      order: (column: string, options = { ascending: true }) => {
        order.push(column);
        ascending = options.ascending;
        return query;
      },
      limit: (rows: number) => {
        window = [0, rows - 1];
        return query;
      },
      range: (start: number, end: number) => {
        window = [start, end];
        return query;
      },
      then: (resolve: (result: unknown) => void) => {
        requests.push(table);
        const tables = tablesOf(dictionaries, versionAt(requests.length));
        const rows = tables[table].filter((row) =>
          filters.every((f) => f(row)),
        );
        rows.sort((a, b) => {
          const column = order.find((c) => a[c] !== b[c]);
          if (!column) return 0;
          return (a[column] as string) < (b[column] as string) === ascending
            ? -1
            : 1;
        });
        const data = rows.slice(window[0], window[1] + 1).map((row) =>
          nested
            ? {
                ...row,
                entries: (row['entries'] as Row[]).filter((entry) =>
                  nested?.includes(entry['position']),
                ),
              }
            : row,
        );
        resolve({ data, count: rows.length, error: null });
      },
    };
    return query;
  };
  /** Stands in for `search_definitions`: finds definitions with this text in them. */
  const rpc = async (
    name: string,
    args: { search_text: string; dictionaries: string[]; max_results: number },
  ) => {
    requests.push(name);
    const tables = tablesOf(dictionaries, versionAt(requests.length));
    const matches = tables.entries
      .filter((row) =>
        (row['definition_text'] as string).includes(args.search_text),
      )
      .map((row) => ({
        slug: at(row, 'sources.slug') as string,
        source_uuid: row['source_uuid'],
        position: row['position'],
        text: row['definition_text'],
      }))
      .filter(({ slug }) => args.dictionaries.includes(slug));
    const data = {
      problem: null,
      total: matches.length,
      dictionaries: args.dictionaries
        .map((slug) => ({
          slug,
          count: matches.filter((match) => match.slug === slug).length,
        }))
        .filter(({ count }) => count > 0),
      matches: matches.slice(0, args.max_results),
    };
    return { data, error: null };
  };
  const schema = { from, rpc };
  const client = { schema: () => schema } as unknown as SupabaseClient;
  return { client, requests };
};
