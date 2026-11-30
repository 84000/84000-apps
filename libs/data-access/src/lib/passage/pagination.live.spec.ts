/**
 * @jest-environment node
 */
// Paging through a work whose passages share sort values never skips or
// repeats a passage. Live (see live.fixture.ts): creates its own work, with a
// published version, and deletes it in afterAll.
import { check, describeLive, serviceClient, uid } from '../../live.fixture';
import type { ContentSource } from '../content-source';
import { getTranslationPassages } from '../publications';
import type { DataClient } from '../types';
import { getWorkPassagesConnection } from './pagination';

type Fixture = {
  uuid: string;
  sort: number;
  toh: string;
  content: string;
  label: string;
};

/** Passages per sort value: groups of 2 and 3 mixed with unique sorts. */
const GROUP_SIZES = [
  2, 1, 3, 1, 1, 2, 1, 3, 2, 1, 1, 3, 1, 2, 1, 2, 3, 1, 1, 2, 1, 3,
];
/** A character budget that binds; one passage in a shared-sort group is longer than all of it. */
const SMALL_BUDGET = 600;

const fixtures = (): Fixture[] => {
  const rows: Fixture[] = [];
  GROUP_SIZES.forEach((size, group) => {
    for (let member = 0; member < size; member += 1) {
      const i = rows.length;
      rows.push({
        uuid: uid(),
        sort: (group + 1) * 10,
        toh: `toh${9100 + member}`,
        content: `p${i} `.padEnd(40 + ((i * 97) % 400), 'x'),
        label: `${group + 1}.${member + 1}`,
      });
    }
  });
  const long = rows.findIndex((row, i) => i > 10 && row.label.endsWith('.2'));
  rows[long].content = 'long '.padEnd(SMALL_BUDGET * 2.5, 'y');
  return rows;
};

/** The work's order: ascending sort, then ascending passage uuid. */
const ordered = (rows: Fixture[]) =>
  [...rows]
    .sort((a, b) =>
      a.sort !== b.sort ? a.sort - b.sort : a.uuid < b.uuid ? -1 : 1,
    )
    .map((row) => row.uuid);

const SOURCES: ContentSource[] = ['draft', 'published'];
const range = (n: number) => Array.from({ length: n }, (_, i) => i + 1);

/** Runs tasks a few at a time. */
const fewAtATime = async <T>(tasks: Array<() => Promise<T>>, width = 4) => {
  const results: T[] = [];
  for (let i = 0; i < tasks.length; i += width) {
    results.push(
      ...(await Promise.all(tasks.slice(i, i + width).map((t) => t()))),
    );
  }
  return results;
};

type Page = {
  uuids: string[];
  next: string | null | undefined;
  prev: string | null | undefined;
  hasMoreAfter: boolean;
  hasMoreBefore: boolean;
};

/**
 * Follows a walk forward from the start, or backward from the end, until the
 * page says there is no more. Pages come back in the work's order.
 */
const walk = async (
  fetchPage: (cursor: string | undefined) => Promise<Page>,
  forward: boolean,
  bound: number,
  label: string,
): Promise<string[]> => {
  const pages: string[][] = [];
  let cursor: string | undefined;
  for (let step = 0; step < bound; step += 1) {
    const page = await fetchPage(cursor);
    pages.push(page.uuids);
    const next = forward
      ? page.hasMoreAfter && page.next
      : page.hasMoreBefore && page.prev;
    if (!next) return (forward ? pages : pages.reverse()).flat();
    cursor = next;
  }
  throw new Error(`${label}: walk did not end`);
};

describeLive('passage paging across shared sort values (local DB)', () => {
  jest.setTimeout(600_000);

  let db: DataClient;
  const work = uid();
  const version = uid();
  const rows = fixtures();
  const order = ordered(rows);
  const bound = rows.length * 2 + 5;

  const insert = async (table: string, values: object[]) => {
    const { error } = await db.from(table).insert(values);
    check(error, `insert ${table}`);
  };

  beforeAll(async () => {
    db = serviceClient();

    await insert('works', [{ uuid: work, title: 'passage paging fixture' }]);
    await insert(
      'passages',
      rows.map((row) => ({ ...row, work_uuid: work, type: 'translation' })),
    );
    await insert('work_versions', [
      { uuid: version, work_uuid: work, version: 'paging-fixture' },
    ]);
    await insert(
      'published_passages',
      rows.map((row) => ({
        ...row,
        work_uuid: work,
        version_uuid: version,
        type: 'translation',
      })),
    );
    const { error } = await db
      .from('works')
      .update({ published_version_uuid: version })
      .eq('uuid', work);
    check(error, 'publish work');
  });

  afterAll(async () => {
    if (!db) return;
    // Passages first: their delete trigger writes a status row for the work,
    // which fails once the work is gone. Deleting the work cascades the rest.
    await db
      .from('works')
      .update({ published_version_uuid: null })
      .eq('uuid', work);
    const passages = await db.from('passages').delete().eq('work_uuid', work);
    const works = await db.from('works').delete().eq('uuid', work);
    check(passages.error ?? works.error, 'cleanup');
  });

  describe.each(SOURCES)('Work.passages, %s source', (source) => {
    const connection = (
      direction: 'FORWARD' | 'BACKWARD',
      limit: number,
    ): Promise<string[]> =>
      walk(
        async (cursor) => {
          const page = await getWorkPassagesConnection({
            client: db,
            workUuid: work,
            cursor,
            limit,
            direction,
            source,
          });
          return {
            uuids: page.nodes.map((node) => node.uuid),
            next: page.nextCursor,
            prev: page.prevCursor,
            hasMoreAfter: page.hasMoreAfter,
            hasMoreBefore: page.hasMoreBefore,
          };
        },
        direction === 'FORWARD',
        bound,
        `${source} ${direction} limit ${limit}`,
      );

    it.each(['FORWARD', 'BACKWARD'] as const)(
      '%s walks return every passage once, in order, at every limit',
      async (direction) => {
        const walks = await fewAtATime(
          range(50).map((limit) => () => connection(direction, limit)),
        );
        walks.forEach((uuids, i) =>
          expect({ limit: i + 1, uuids }).toEqual({
            limit: i + 1,
            uuids: order,
          }),
        );
      },
    );

    it('AROUND a cursor inside a shared-sort group returns a contiguous run holding it', async () => {
      const groupSorts = new Set(
        rows
          .filter((row) => rows.filter((r) => r.sort === row.sort).length > 1)
          .map((row) => row.sort),
      );
      const cases = rows
        .filter((row) => groupSorts.has(row.sort))
        .flatMap((row) =>
          [1, 2, 3, 4, 5, 7, 10, 50].map((limit) => ({
            cursor: row.uuid,
            limit,
          })),
        );
      const pages = await fewAtATime(
        cases.map(
          ({ cursor, limit }) =>
            () =>
              getWorkPassagesConnection({
                client: db,
                workUuid: work,
                cursor,
                limit,
                direction: 'AROUND',
                source,
              }),
        ),
      );

      pages.forEach((page, i) => {
        const { cursor, limit } = cases[i];
        const uuids = page.nodes.map((node) => node.uuid);
        const start = order.indexOf(uuids[0]);
        expect(uuids).toContain(cursor);
        expect({ cursor, limit, uuids }).toEqual({
          cursor,
          limit,
          uuids: order.slice(start, start + uuids.length),
        });
        expect(uuids.length).toBeLessThanOrEqual(limit);
      });
    });
  });

  // get_passages_page reads draft passages only.
  describe('getTranslationPassages', () => {
    const rpc = (
      direction: 'forward' | 'backward',
      maxPassages: number,
      maxCharacters?: number,
    ): Promise<string[]> =>
      walk(
        async (cursor) => {
          const page = await getTranslationPassages({
            client: db,
            uuid: work,
            cursor,
            maxPassages,
            maxCharacters,
            direction,
          });
          return {
            uuids: page.passages.map((passage) => passage.uuid),
            next: page.nextCursor,
            prev: page.prevCursor,
            hasMoreAfter: page.hasMoreAfter,
            hasMoreBefore: page.hasMoreBefore,
          };
        },
        direction === 'forward',
        bound,
        `rpc ${direction} size ${maxPassages} budget ${maxCharacters ?? 'default'}`,
      );

    it.each(['forward', 'backward'] as const)(
      '%s walks return every passage once, in order, at every page size',
      async (direction) => {
        const walks = await fewAtATime(
          range(20).map((size) => () => rpc(direction, size)),
        );
        walks.forEach((uuids, i) =>
          expect({ size: i + 1, uuids }).toEqual({ size: i + 1, uuids: order }),
        );
      },
    );

    it.each(['forward', 'backward'] as const)(
      '%s walks under a binding character budget still return every passage once',
      async (direction) => {
        const sizes = [1, 2, 3, 5, 8, 20];
        const walks = await fewAtATime(
          sizes.map((size) => () => rpc(direction, size, SMALL_BUDGET)),
        );
        walks.forEach((uuids, i) =>
          expect({ size: sizes[i], uuids }).toEqual({
            size: sizes[i],
            uuids: order,
          }),
        );
      },
    );
  });
});
