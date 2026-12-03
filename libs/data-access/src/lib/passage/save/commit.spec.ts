import {
  CHUNK_ANNOTATIONS,
  CHUNK_PASSAGES,
  chunkCommit,
  commitSave,
  conflictOf,
  rolledBack,
  type SaveCommit,
} from './commit';
import type { AnnotationWriteRow, PassageWriteRow } from './types';

const passageRow = (uuid: string): PassageWriteRow => ({
  uuid,
  work_uuid: 'w',
  content: '',
  label: '',
  sort: 0,
  type: 'translation',
  xmlId: null,
  parent: null,
  toh: null,
});

const annotationRow = (uuid: string, passage: string): AnnotationWriteRow => ({
  uuid,
  passage_uuid: passage,
  type: 'paragraph',
  start: 0,
  end: 0,
  content: [],
  toh: null,
});

const commitOf = (
  passages: number,
  annotationsEach = 0,
  extra: Partial<SaveCommit> = {},
): SaveCommit => {
  const rows = Array.from({ length: passages }, (_, at) =>
    passageRow(`p${at}`),
  );
  return {
    passages: rows,
    labels: [],
    annotations: rows.flatMap((row) =>
      Array.from({ length: annotationsEach }, (_, at) =>
        annotationRow(`${row.uuid}-a${at}`, row.uuid),
      ),
    ),
    deleteAnnotations: [],
    deletePassages: [],
    ...extra,
  };
};

describe('chunkCommit', () => {
  it('commits a save within the limits in one call', () => {
    const commit = commitOf(CHUNK_PASSAGES, 2);
    expect(chunkCommit(commit)).toEqual([commit]);
  });

  it('splits a large save by passages, each with its annotations', () => {
    const chunks = chunkCommit(commitOf(CHUNK_PASSAGES * 2 + 1, 1));

    expect(chunks.map((chunk) => chunk.passages.length)).toEqual([
      CHUNK_PASSAGES,
      CHUNK_PASSAGES,
      1,
    ]);
    chunks.forEach((chunk) =>
      expect(
        chunk.annotations.every((row) =>
          chunk.passages.some((p) => p.uuid === row.passage_uuid),
        ),
      ).toBe(true),
    );
  });

  it('splits by annotations, and puts a passage with too many alone', () => {
    const commit = commitOf(3, 1);
    commit.annotations.push(
      ...Array.from({ length: CHUNK_ANNOTATIONS }, (_, at) =>
        annotationRow(`big-${at}`, 'p1'),
      ),
    );

    expect(
      chunkCommit(commit).map((chunk) => chunk.passages.map((p) => p.uuid)),
    ).toEqual([['p0'], ['p1'], ['p2']]);
  });

  it('counts the annotations of passages it does not rewrite', () => {
    const commit = commitOf(0);
    commit.annotations = ['a', 'b'].flatMap((passage) =>
      Array.from({ length: CHUNK_ANNOTATIONS }, (_, at) =>
        annotationRow(`${passage}-${at}`, passage),
      ),
    );

    expect(
      chunkCommit(commit).map((chunk) => chunk.annotations.length),
    ).toEqual([CHUNK_ANNOTATIONS, CHUNK_ANNOTATIONS]);
  });

  it('never splits a save that deletes or renumbers', () => {
    [
      { deletePassages: ['x'] },
      { deleteAnnotations: ['x'] },
      { labels: [{ uuid: 'x', label: '1' }] },
    ].forEach((extra) => {
      const commit = commitOf(CHUNK_PASSAGES + 1, 0, extra);
      expect(chunkCommit(commit)).toEqual([commit]);
    });
  });
});

describe('rolledBack', () => {
  it.each([
    // A connection exception (class 08).
    '08000',
    '08003',
    '08006',
    '08P01',
    // A server shutdown or restart.
    '57P01',
    '57P02',
    '57P03',
    // PostgREST losing its database connection.
    'PGRST001',
  ])('is false for %s: the COMMIT may have landed', (code) => {
    expect(rolledBack(code)).toBe(false);
  });

  it.each([
    '23505',
    '42501',
    '40001',
    'P0001',
    '57014',
    '57P04',
    'PGRST116',
    'PGRST202',
    'PGRST003',
    'PGRST0010',
  ])('is true for %s: the call rolled back', (code) => {
    expect(rolledBack(code)).toBe(true);
  });

  it.each([undefined, null, '', 'fetch failed', 8006, {}])(
    'is false for the non-code value %p',
    (code) => {
      expect(rolledBack(code)).toBe(false);
    },
  );
});

describe('commitSave', () => {
  beforeEach(() => {
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  const clientFailing = (
    call: number,
    error: { message: string; code: string },
  ) => {
    let calls = 0;
    return {
      rpc: jest.fn(() =>
        Promise.resolve({ error: ++calls === call ? error : null }),
      ),
    } as never;
  };

  it('says nothing was saved when Postgres or PostgREST refused the call', async () => {
    for (const code of ['P0001', '23503', 'PGRST202']) {
      const result = await commitSave(
        clientFailing(1, { message: 'no', code }),
        commitOf(1),
      );
      expect(result).toEqual({
        error: 'Nothing was saved: no',
        savedPassages: 0,
        outcomeUnknown: false,
      });
    }
  });

  it('says the save may have been applied when the response was lost', async () => {
    const result = await commitSave(
      clientFailing(1, { message: 'fetch failed', code: '' }),
      commitOf(1),
    );
    expect(result).toMatchObject({
      error: 'The save may have been applied: fetch failed',
      outcomeUnknown: true,
    });
  });

  // A thrown call was sent with no answer, unlike an error the client returns.
  it('says the save may have been applied when the call threw', async () => {
    const client = {
      rpc: jest.fn(() => Promise.reject(new Error('socket hang up'))),
    } as never;
    expect(await commitSave(client, commitOf(1))).toEqual({
      error: 'The save may have been applied: socket hang up',
      savedPassages: 0,
      outcomeUnknown: true,
    });
  });

  it('says the save may have been applied when the connection was lost', async () => {
    const result = await commitSave(
      clientFailing(1, { message: 'connection lost', code: '08006' }),
      commitOf(1),
    );
    expect(result).toEqual({
      error: 'The save may have been applied: connection lost',
      savedPassages: 0,
      outcomeUnknown: true,
    });
  });

  it('says the rest may have been saved when the connection was lost after a chunk', async () => {
    const result = await commitSave(
      clientFailing(2, { message: 'connection lost', code: '08006' }),
      commitOf(CHUNK_PASSAGES + 1),
      { chunked: true },
    );
    expect(result).toEqual({
      error: `Partly saved: the first ${CHUNK_PASSAGES} of ${CHUNK_PASSAGES + 1} passages were saved, and the rest may have been: connection lost`,
      savedPassages: CHUNK_PASSAGES,
      outcomeUnknown: true,
    });
  });

  it('reports the chunks written before a failure', async () => {
    const result = await commitSave(
      clientFailing(2, { message: 'timeout', code: '57014' }),
      commitOf(CHUNK_PASSAGES + 1),
      { chunked: true },
    );
    expect(result).toEqual({
      error: `Partly saved: the first ${CHUNK_PASSAGES} of ${CHUNK_PASSAGES + 1} passages were saved, and the rest were not: timeout`,
      savedPassages: CHUNK_PASSAGES,
      outcomeUnknown: false,
    });
  });

  it('commits a large save in one call unless asked to chunk it', async () => {
    const client = clientFailing(0, { message: '', code: '' }) as unknown as {
      rpc: jest.Mock;
    };
    const commit = commitOf(CHUNK_PASSAGES * 2, 1);
    expect(await commitSave(client as never, commit)).toEqual({
      savedPassages: CHUNK_PASSAGES * 2,
      versions: [],
    });
    expect(client.rpc).toHaveBeenCalledTimes(1);
  });

  it('sends expected versions only when there are some', async () => {
    const client = {
      rpc: jest.fn(() => Promise.resolve({ data: {}, error: null })),
    };
    await commitSave(client as never, commitOf(1));
    await commitSave(
      client as never,
      commitOf(1, 0, { expected: { p0: 4, new: null } }),
    );
    expect(client.rpc.mock.calls[0]).toEqual([
      'apply_passage_save',
      expect.not.objectContaining({ p_expected: expect.anything() }),
    ]);
    expect(client.rpc.mock.calls[1]).toEqual([
      'apply_passage_save',
      expect.objectContaining({
        p_expected: [
          { uuid: 'p0', version: 4 },
          { uuid: 'new', version: null },
        ],
      }),
    ]);
  });

  it('checks in each chunk every expected version not yet written', async () => {
    const client = {
      rpc: jest.fn((_name: string, args: { p_passages: { uuid: string }[] }) =>
        Promise.resolve({
          data: {
            versions: args.p_passages.slice(0, 1).map((row) => ({
              uuid: row.uuid,
              before: 1,
              after: 2,
            })),
          },
          error: null,
        }),
      ),
    };
    const last = `p${CHUNK_PASSAGES}`;
    const result = await commitSave(
      client as never,
      commitOf(CHUNK_PASSAGES + 1, 0, {
        expected: { p0: 1, [last]: 1, elsewhere: 7 },
      }),
      { chunked: true },
    );
    const sent = client.rpc.mock.calls.map(
      ([, args]) => (args as { p_expected?: { uuid: string }[] }).p_expected,
    );
    expect(sent).toEqual([
      [
        { uuid: 'p0', version: 1 },
        { uuid: last, version: 1 },
        { uuid: 'elsewhere', version: 7 },
      ],
      [
        { uuid: last, version: 1 },
        { uuid: 'elsewhere', version: 7 },
      ],
    ]);
    expect(result).toEqual({
      savedPassages: CHUNK_PASSAGES + 1,
      versions: [
        { uuid: 'p0', before: 1, after: 2 },
        { uuid: last, before: 1, after: 2 },
      ],
    });
  });

  it('reports a refused stale save as a conflict naming the passages', async () => {
    const result = await commitSave(
      clientFailing(1, {
        message:
          'apply_passage_save: passages changed since they were read: a, b',
        code: 'PT409',
        details: '["a","b"]',
        hint: 'version',
      } as never),
      commitOf(1, 0, { expected: { a: 1, b: 2 } }),
    );
    expect(result).toEqual({
      error: 'Nothing was saved: passages changed since they were read: a, b',
      savedPassages: 0,
      outcomeUnknown: false,
      conflict: ['a', 'b'],
    });
  });

  it('keeps the chunks written before a conflict', async () => {
    const result = await commitSave(
      clientFailing(2, {
        message: 'changed',
        code: 'PT409',
        details: '["x"]',
        hint: 'version',
      } as never),
      commitOf(CHUNK_PASSAGES + 1, 0, { expected: { x: 1 } }),
      { chunked: true },
    );
    expect(result).toMatchObject({
      savedPassages: CHUNK_PASSAGES,
      conflict: ['x'],
      outcomeUnknown: false,
    });
  });
});

describe('conflictOf', () => {
  it('reads the passages only from a version conflict', () => {
    expect(
      conflictOf({ code: 'PT409', hint: 'version', details: '["u"]' }),
    ).toEqual(['u']);
    expect(conflictOf({ code: 'PT409', hint: 'rows', details: 'stale' })).toBe(
      undefined,
    );
    expect(conflictOf({ code: '23505' })).toBe(undefined);
  });
});
