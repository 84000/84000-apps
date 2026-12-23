import type { SupabaseClient } from '@supabase/supabase-js';

type Row = Record<string, unknown>;
type Tables = Record<
  'sources' | 'entries' | 'lookup_keys' | 'equivalents',
  Row[]
>;
type Write = { table: string; method: string; rows: Row[] };

/**
 * An in-memory `lexicon` behind the few client calls the import makes. `writes`
 * records the requests, and `onWrite` runs before each and can throw to fail it.
 */
export const fakeLexicon = (onWrite?: (write: Write) => void) => {
  const tables: Tables = {
    sources: [],
    entries: [],
    lookup_keys: [],
    equivalents: [],
  };
  const writes: Write[] = [];
  let created = 0;

  const from = (table: keyof Tables) => {
    const filters: ((row: Row) => boolean)[] = [];
    const matching = () =>
      tables[table].filter((row) => filters.every((keep) => keep(row)));
    let act = (): Row[] => matching();
    let limit = Infinity;
    let descending: string | undefined;

    const write = (method: string, rows: Row[], apply: () => Row[]) => {
      act = () => {
        onWrite?.({ table, method, rows });
        writes.push({ table, method, rows });
        return apply();
      };
      return query;
    };
    const remove = () => {
      const gone = new Set(matching());
      tables[table] = tables[table].filter((row) => !gone.has(row));
      if (table === 'entries') {
        const parents = new Set(
          [...gone].map((row) => `${row['source_uuid']} ${row['position']}`),
        );
        for (const child of ['lookup_keys', 'equivalents'] as const) {
          tables[child] = tables[child].filter(
            (row) =>
              !parents.has(`${row['source_uuid']} ${row['entry_position']}`),
          );
        }
      }
      return [];
    };

    const query = {
      select: () => query,
      eq: (column: string, value: unknown) => {
        filters.push((row) => row[column] === value);
        return query;
      },
      gt: (column: string, value: number) => {
        filters.push((row) => (row[column] as number) > value);
        return query;
      },
      order: (column: string) => {
        descending = column;
        return query;
      },
      limit: (rows: number) => {
        limit = rows;
        return query;
      },
      insert: (values: Row | Row[]) => {
        const rows = [values].flat();
        return write('insert', rows, () => {
          const stored = rows.map((row) =>
            table === 'sources'
              ? { uuid: `uuid-${(created += 1)}`, imported_at: 'now', ...row }
              : row,
          );
          tables[table].push(...stored);
          return stored;
        });
      },
      update: (values: Row) =>
        write('update', [values], () =>
          matching().map((row) => Object.assign(row, values)),
        ),
      upsert: (rows: Row[]) =>
        write('upsert', rows, () =>
          rows.map((row) => {
            // `sources.slug` is unique, and checked row by row.
            if (
              tables.sources.some(
                (s) => s['slug'] === row['slug'] && s['uuid'] !== row['uuid'],
              )
            ) {
              throw new Error('duplicate slug');
            }
            const old = tables.sources.find((s) => s['uuid'] === row['uuid']);
            if (!old) tables.sources.push(row);
            return old ? Object.assign(old, row) : row;
          }),
        ),
      delete: () => write('delete', [], remove),
      then: (resolve: (result: unknown) => void) => {
        try {
          const rows = act();
          if (descending) {
            const by = descending;
            rows.sort((a, b) => (b[by] as number) - (a[by] as number));
          }
          resolve({
            data: rows.slice(0, limit).map((row) => ({ ...row })),
            count: rows.length,
            error: null,
          });
        } catch (error) {
          resolve({ data: null, count: null, error });
        }
      },
    };
    return query;
  };

  const client = { schema: () => ({ from, url: 'http://localhost/rest/v1' }) };
  return { client: client as unknown as SupabaseClient, tables, writes };
};
