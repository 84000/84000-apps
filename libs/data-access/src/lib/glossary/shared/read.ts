import type { DataClient } from '../../types';
import { unwrap } from '../entry/stored';
import type {
  SharedAffected,
  SharedAuthorityFields,
  SharedNameFields,
} from './types';

/** An `authorities` row as a shared edit reads it. */
export type SharedAuthorityRow = {
  uuid: string;
  headword: string;
  headword_language: string | null;
  definition: string | null;
};

/** A `names` row as a shared edit reads it. */
export type SharedNameRow = {
  uuid: string;
  authority_uuid: string;
  language: string | null;
  content: string;
  content_transformed: string | null;
};

/** One user of a row, as `read_shared_usage` returns it. */
type UsageUser = {
  kind: 'authority' | 'name';
  row_uuid: string;
  user_kind: 'entry' | 'creator';
  user_uuid: string;
  work_uuid: string;
  name: string | null;
  type: string | null;
};

type UsageWork = { uuid: string; toh: string | null; title: string | null };

/** Everything a shared edit is planned from. */
export type SharedState = {
  authorities: Map<string, SharedAuthorityRow>;
  names: Map<string, SharedNameRow>;
  /** Who uses each row, by `authority:<uuid>` or `name:<uuid>`. */
  affected: Map<string, SharedAffected>;
};

/** The key of a row in `SharedState.affected`. */
export const usageKey = (kind: 'authority' | 'name', uuid: string) =>
  `${kind}:${uuid}`;

export const authorityFields = (
  row: SharedAuthorityRow,
): SharedAuthorityFields => ({
  headword: row.headword,
  headwordLanguage: row.headword_language,
  definition: row.definition,
});

export const nameFields = (row: SharedNameRow): SharedNameFields => ({
  language: row.language,
  content: row.content,
  contentTransformed: row.content_transformed,
});

const emptyAffected = (): SharedAffected => ({
  entryCount: 0,
  creatorCount: 0,
  works: [],
});

/** Groups the users of each row by work, in the order the read returns works. */
const groupUsers = (users: UsageUser[], works: UsageWork[]) => {
  const affected = new Map<string, SharedAffected>();
  const order = new Map(works.map((w, i) => [w.uuid, i]));
  const byWork = new Map(works.map((w) => [w.uuid, w]));
  for (const user of users) {
    const key = usageKey(user.kind, user.row_uuid);
    const row = affected.get(key) ?? emptyAffected();
    affected.set(key, row);
    let work = row.works.find((w) => w.workUuid === user.work_uuid);
    if (!work) {
      const stored = byWork.get(user.work_uuid);
      work = {
        workUuid: user.work_uuid,
        toh: stored?.toh ?? null,
        title: stored?.title ?? null,
        entries: [],
        creators: [],
      };
      row.works.push(work);
    }
    if (user.user_kind === 'entry') {
      work.entries.push({ uuid: user.user_uuid, name: user.name });
      row.entryCount += 1;
    } else {
      work.creators.push({ uuid: user.user_uuid, type: user.type ?? '' });
      row.creatorCount += 1;
    }
  }
  for (const row of affected.values()) {
    row.works.sort(
      (a, b) =>
        (order.get(a.workUuid) ?? Infinity) -
        (order.get(b.workUuid) ?? Infinity),
    );
  }
  return affected;
};

/**
 * Reads the rows a shared edit names and who uses them. Throws when a read
 * fails. A row that does not exist is absent from its map.
 */
export const readSharedState = async (
  client: DataClient,
  authorityUuids: readonly string[],
  nameUuids: readonly string[],
): Promise<SharedState> => {
  const [authorities, names, usage] = await Promise.all([
    authorityUuids.length
      ? client
          .from('authorities')
          .select('uuid,headword,headword_language,definition')
          .in('uuid', authorityUuids)
      : { data: [], error: null },
    nameUuids.length
      ? client
          .from('names')
          .select('uuid,authority_uuid,language,content,content_transformed')
          .in('uuid', nameUuids)
      : { data: [], error: null },
    client.rpc('read_shared_usage', {
      p_authority_uuids: authorityUuids,
      p_name_uuids: nameUuids,
    }),
  ]);
  if (usage.error) {
    throw new Error(`read who uses the rows: ${usage.error.message}`);
  }
  const read = usage.data as { users: UsageUser[]; works: UsageWork[] } | null;
  if (!read || !Array.isArray(read.users) || !Array.isArray(read.works)) {
    throw new Error('read who uses the rows: unexpected result');
  }
  const affected = groupUsers(read.users, read.works);
  const all = [
    ...authorityUuids.map((u) => usageKey('authority', u)),
    ...nameUuids.map((u) => usageKey('name', u)),
  ];
  for (const key of all) {
    if (!affected.has(key)) affected.set(key, emptyAffected());
  }
  return {
    authorities: new Map(
      unwrap<SharedAuthorityRow>(authorities, 'read authorities').map((r) => [
        r.uuid,
        r,
      ]),
    ),
    names: new Map(
      unwrap<SharedNameRow>(names, 'read names').map((r) => [r.uuid, r]),
    ),
    affected,
  };
};
