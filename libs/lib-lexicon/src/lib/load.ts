import { createHash } from 'node:crypto';
import postgres from 'postgres';
import type { Dictionary } from './manifest';
import type { DictionaryRows } from './rows';

export type LoadOutcome = 'added' | 'replaced' | 'source updated' | 'unchanged';

type Transaction = postgres.TransactionSql;

const BATCH = 5000;
/** Between a row's values when it is hashed. */
const SEPARATOR = '\x1f';
const LOCAL_HOSTS = ['localhost', '127.0.0.1', '[::1]'];

/**
 * Opens one connection. A remote one is encrypted unless its URL says
 * otherwise. `target` names the database without its credentials.
 */
export const connect = (databaseUrl: string) => {
  const url = URL.canParse(databaseUrl) ? new URL(databaseUrl) : undefined;
  if (!url || !/^postgres(ql)?:$/.test(url.protocol)) {
    throw new Error('the database URL is not a postgres:// URL');
  }
  // An unescaped `/`, `?` or `#` ends the password early, and the rest of it
  // would be read as the database name and printed.
  if (/:\/\/[^/?#]*[/?#].*@/.test(databaseUrl)) {
    throw new Error(
      'the database URL has a special character in its password that must be percent-encoded',
    );
  }
  // The client lets the last `?host=` replace the host.
  const host = url.searchParams.getAll('host').at(-1) ?? url.hostname;
  const encrypt =
    !LOCAL_HOSTS.includes(host) && !url.searchParams.get('sslmode');
  const sql = postgres(databaseUrl, {
    max: 1,
    // Supabase's pooler doesn't support prepared statements.
    prepare: false,
    onnotice: false,
    ...(encrypt && { ssl: 'require' }),
  });
  const { host: hosts, port, database } = sql.options;
  return { sql, target: `${hosts}:${port}/${database}` };
};

type Digest = { rows: number; md5: string };
const digest = <T>(rows: T[], values: (row: T) => (string | number)[]) => {
  const all = createHash('md5');
  for (const row of rows) {
    all.update(
      createHash('md5').update(values(row).join(SEPARATOR)).digest('hex'),
    );
  }
  return { rows: rows.length, md5: all.digest('hex') };
};

/** A count and hash per table, which `storedDigests` computes in the database. */
const expectedDigests = ({ entries, keys, equivalents }: DictionaryRows) => ({
  entries: digest(entries, (r) => [
    r.position,
    r.headword,
    r.headwordNormalized,
    r.definition,
    r.definitionText,
  ]),
  keys: digest(keys, (r) => [
    r.entryPosition,
    r.position,
    r.key,
    r.keyNormalized,
  ]),
  equivalents: digest(equivalents, (r) => [
    r.entryPosition,
    r.position,
    r.language,
    r.term,
    r.termNormalized,
  ]),
});
type Digests = ReturnType<typeof expectedDigests>;

const storedDigests = async (
  tx: Transaction,
  source: string,
): Promise<Digests> => {
  const [entries] = await tx<Digest[]>`
    select count(*)::int as rows, md5(coalesce(string_agg(md5(concat_ws(${SEPARATOR}::text,
      position, headword, headword_normalized, definition, definition_text)), ''
      order by position), '')) as md5
    from lexicon.entries where source_uuid = ${source}`;
  const [keys] = await tx<Digest[]>`
    select count(*)::int as rows, md5(coalesce(string_agg(md5(concat_ws(${SEPARATOR}::text,
      entry_position, position, key, key_normalized)), ''
      order by position), '')) as md5
    from lexicon.lookup_keys where source_uuid = ${source}`;
  const [equivalents] = await tx<Digest[]>`
    select count(*)::int as rows, md5(coalesce(string_agg(md5(concat_ws(${SEPARATOR}::text,
      entry_position, position, language, term, term_normalized)), ''
      order by entry_position, position), '')) as md5
    from lexicon.equivalents where source_uuid = ${source}`;
  return { entries, keys, equivalents };
};

const sameDigests = (a: Digests, b: Digests) =>
  (Object.keys(a) as (keyof Digests)[]).every(
    (table) => a[table].rows === b[table].rows && a[table].md5 === b[table].md5,
  );

const batches = <T>(rows: T[]): T[][] =>
  Array.from({ length: Math.ceil(rows.length / BATCH) }, (_, i) =>
    rows.slice(i * BATCH, (i + 1) * BATCH),
  );

const insertRows = async (
  tx: Transaction,
  source: string,
  { entries, keys, equivalents }: DictionaryRows,
) => {
  for (const batch of batches(entries)) {
    await tx`
      insert into lexicon.entries
        (source_uuid, position, headword, headword_normalized, definition, definition_text)
      select ${source}::uuid, * from unnest(
        ${batch.map((r) => r.position)}::int[],
        ${batch.map((r) => r.headword)}::text[],
        ${batch.map((r) => r.headwordNormalized)}::text[],
        ${batch.map((r) => r.definition)}::text[],
        ${batch.map((r) => r.definitionText)}::text[])`;
  }
  for (const batch of batches(keys)) {
    await tx`
      insert into lexicon.lookup_keys
        (source_uuid, entry_position, position, key, key_normalized)
      select ${source}::uuid, * from unnest(
        ${batch.map((r) => r.entryPosition)}::int[],
        ${batch.map((r) => r.position)}::int[],
        ${batch.map((r) => r.key)}::text[],
        ${batch.map((r) => r.keyNormalized)}::text[])`;
  }
  for (const batch of batches(equivalents)) {
    await tx`
      insert into lexicon.equivalents
        (source_uuid, entry_position, position, language, term, term_normalized)
      select ${source}::uuid, * from unnest(
        ${batch.map((r) => r.entryPosition)}::int[],
        ${batch.map((r) => r.position)}::int[],
        ${batch.map((r) => r.language)}::text[],
        ${batch.map((r) => r.term)}::text[],
        ${batch.map((r) => r.termNormalized)}::text[])`;
  }
};

/**
 * Makes `lexicon` hold exactly these rows for one source, in one transaction.
 * Rows are compared by hash, so a source whose rows are already right keeps
 * them, and a load that stored anything else than was read is rolled back.
 */
export const loadDictionary = (
  sql: postgres.Sql,
  dictionary: Dictionary,
  rows: DictionaryRows,
): Promise<LoadOutcome> =>
  sql.begin(async (tx) => {
    await tx`set local statement_timeout = 0`;
    const details = tx`
      (${dictionary.title}::text, ${dictionary.citation}::text, ${dictionary.license}::text,
       ${dictionary.permission}::public.app_permission, ${dictionary.languages.headword}::text,
       ${dictionary.languages.definition}::text[], ${dictionary.machine_generated}::boolean,
       ${tx.json(rows.checksums)}::jsonb)`;
    const expected = expectedDigests(rows);

    const [current] = await tx<{ uuid: string }[]>`
      select uuid from lexicon.sources where slug = ${dictionary.slug} for update`;
    const hasRows =
      current && sameDigests(await storedDigests(tx, current.uuid), expected);

    let source = current?.uuid;
    let detailsChanged = false;
    if (source) {
      const updated = await tx`
        update lexicon.sources
        set (title, citation, license_note, permission, headword_language,
             definition_languages, machine_generated, file_checksums) = ${details}
        where uuid = ${source}
          and (title, citation, license_note, permission, headword_language,
               definition_languages, machine_generated, file_checksums)
            is distinct from ${details}`;
      detailsChanged = updated.count > 0;
    } else {
      const [added] = await tx<{ uuid: string }[]>`
        insert into lexicon.sources
          (slug, title, citation, license_note, permission, headword_language,
           definition_languages, machine_generated, file_checksums)
        select ${dictionary.slug}, d.* from (values ${details}) d
        returning uuid`;
      source = added.uuid;
    }
    if (hasRows) return detailsChanged ? 'source updated' : 'unchanged';

    if (current) {
      // Keys and equivalents go with their entries.
      await tx`delete from lexicon.entries where source_uuid = ${source}`;
      await tx`update lexicon.sources set imported_at = now() where uuid = ${source}`;
    }
    await insertRows(tx, source, rows);
    if (!sameDigests(await storedDigests(tx, source), expected)) {
      throw new Error(
        'the stored rows differ from the files, so nothing was kept',
      );
    }
    return current ? 'replaced' : 'added';
  });
