import { createWriteSessionDocumentsTool } from './write-session-documents';
import type { DataClient } from '@eightyfourthousand/data-access';
import {
  deliverablesWithoutVerdict,
  hasPermission,
  prepareSessionUploads,
  resolveToh,
  writeSessionManifest,
  writeSessionNoteRecords,
} from '@eightyfourthousand/data-access';

jest.mock('@eightyfourthousand/data-access', () => ({
  SESSION_STAGES: ['stage0', 'stage1'],
  SESSION_NOTES_FOLDER: 'sessions',
  SESSION_RECORDS_NAME: 'records',
  SESSION_VERDICTS: [
    'usable as is',
    'usable with changes',
    'not usable',
    'no answer',
  ],
  VERDICT_SOURCES: ['asked', 'volunteered'],
  VERDICT_WORDS_LIMIT: 500,
  SESSION_SUMMARY_LIMIT: 500,
  hasPermission: jest.fn(),
  prepareSessionUploads: jest.fn(),
  writeSessionManifest: jest.fn(),
  writeSessionNoteRecords: jest.fn(),
  deliverablesWithoutVerdict: jest.fn(),
  resolveToh: jest.fn(),
  invalidSessionFilenames: (filenames: string[]) =>
    filenames.filter((n) => !n || n.includes('/') || n === '..'),
  sessionToh: (input: string) =>
    /^toh\d+/.test(input.trim().toLowerCase())
      ? input.trim().toLowerCase()
      : undefined,
  reservedWriteNames: (filenames: string[]) =>
    filenames.filter((n) => n === 'manifest.json'),
  sessionPath: ({
    toh,
    stage,
    filename,
  }: {
    toh: string;
    stage: string;
    filename: string;
  }) => `${toh}/${stage}/${filename}`,
}));

const mockedHasPermission = jest.mocked(hasPermission);
const mockedPrepare = jest.mocked(prepareSessionUploads);
const mockedManifest = jest.mocked(writeSessionManifest);
const mockedResolveToh = jest.mocked(resolveToh);
const mockedRecords = jest.mocked(writeSessionNoteRecords);
const mockedWithout = jest.mocked(deliverablesWithoutVerdict);

const upload = {
  path: 'toh345/stage1/toh345_stage1.docx',
  filename: 'toh345_stage1.docx',
  contentType:
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  uploadUrl: 'https://storage/upload',
  token: 'token',
};

describe('write-session-documents tool', () => {
  const client = {} as DataClient;
  const tool = createWriteSessionDocumentsTool(client, 'user-uuid');
  const extra = {} as Parameters<typeof tool.handler>[1];

  const args = {
    toh: 'toh345',
    stage: 'stage1',
    files: [{ filename: 'toh345_stage1.docx', role: 'primary' }],
  };

  const call = (overrides = {}) =>
    tool.handler({ ...args, ...overrides } as never, extra);

  beforeEach(() => {
    jest.clearAllMocks();
    mockedHasPermission.mockResolvedValue(true);
    mockedPrepare.mockResolvedValue({ uploads: [upload] });
    mockedManifest.mockResolvedValue({
      path: 'toh345/stage1/manifest.json',
    });
    mockedResolveToh.mockResolvedValue([
      { workUuid: 'work-uuid' },
    ] as unknown as Awaited<ReturnType<typeof resolveToh>>);
    mockedWithout.mockImplementation(async ({ deliverables }) => ({
      without: deliverables,
    }));
    mockedRecords.mockResolvedValue({
      path: 'toh345/sessions/records/saves/x.json',
    });
  });

  it('refuses without harness.edit', async () => {
    mockedHasPermission.mockResolvedValue(false);

    const result = await call();

    expect(result.isError).toBe(true);
    expect(mockedPrepare).not.toHaveBeenCalled();
  });

  it('returns an upload url and content type per file', async () => {
    const result = await call();

    expect(JSON.parse((result.content[0] as { text: string }).text)).toEqual({
      toh: 'toh345',
      stage: 'stage1',
      uploads: [upload],
      manifestPath: 'toh345/stage1/manifest.json',
      suggestion: {
        askVerdict: true,
        deliverables: [{ stage: 'stage1', filename: 'toh345_stage1.docx' }],
        text: expect.stringContaining('stage1/toh345_stage1.docx'),
      },
    });
  });

  it('stamps the manifest with the caller from the token, not the agent', async () => {
    await call({ model: { name: 'claude-opus-5' }, userUuid: 'spoofed' });

    expect(mockedManifest).toHaveBeenCalledWith(
      expect.objectContaining({
        userUuid: 'user-uuid',
        workUuid: 'work-uuid',
        files: [
          {
            filename: 'toh345_stage1.docx',
            contentType: upload.contentType,
            role: 'primary',
          },
        ],
      }),
    );
  });

  it('refuses a work name that is not a Tohoku number', async () => {
    const result = await call({ toh: 'archive' });

    expect(result.isError).toBe(true);
    expect(mockedPrepare).not.toHaveBeenCalled();
  });

  it('resolves the work from the toh rather than taking it from the agent', async () => {
    await call({ workUuid: 'spoofed-work' });

    expect(mockedResolveToh).toHaveBeenCalledWith({
      client,
      toh: 'toh345',
    });
    expect(mockedManifest).toHaveBeenCalledWith(
      expect.objectContaining({ workUuid: 'work-uuid' }),
    );
  });

  it('logs and records no work when a toh resolves to several, and still saves', async () => {
    // A number belongs to one work, so this is a catalogue anomaly rather than
    // something to resolve by picking one.
    const logged = jest.spyOn(console, 'error').mockImplementation(() => {
      /* silence */
    });
    mockedResolveToh.mockResolvedValue([
      { workUuid: 'one' },
      { workUuid: 'two' },
    ] as unknown as Awaited<ReturnType<typeof resolveToh>>);

    const result = await call();

    expect(result.isError).toBeUndefined();
    expect(mockedManifest).toHaveBeenCalledWith(
      expect.objectContaining({ workUuid: undefined }),
    );
    expect(logged).toHaveBeenCalled();

    logged.mockRestore();
  });

  it('records no work for an uncatalogued toh, quietly, and still saves', async () => {
    const logged = jest.spyOn(console, 'error').mockImplementation(() => {
      /* silence */
    });
    mockedResolveToh.mockResolvedValue([]);

    const result = await call();

    expect(result.isError).toBeUndefined();
    expect(mockedManifest).toHaveBeenCalledWith(
      expect.objectContaining({ workUuid: undefined }),
    );
    expect(logged).not.toHaveBeenCalled();

    logged.mockRestore();
  });

  it('rejects a filename that is a path', async () => {
    const result = await call({
      files: [{ filename: '../archive/x.md', role: 'supporting' }],
    });

    expect(result.isError).toBe(true);
    expect(mockedPrepare).not.toHaveBeenCalled();
  });

  it('refuses to hand out an upload url for the manifest', async () => {
    const result = await call({
      files: [{ filename: 'manifest.json', role: 'supporting' }],
    });

    expect(result.isError).toBe(true);
    expect(mockedPrepare).not.toHaveBeenCalled();
  });

  it('rejects the same file listed twice', async () => {
    const result = await call({
      files: [
        { filename: 'a.md', role: 'primary' },
        { filename: 'a.md', role: 'supporting' },
      ],
    });

    expect(result.isError).toBe(true);
    expect((result.content[0] as { text: string }).text).toContain('a.md');
    expect(mockedPrepare).not.toHaveBeenCalled();
  });

  it('surfaces a failed archive rather than handing out an upload url', async () => {
    mockedPrepare.mockResolvedValue({ error: 'archive is append-only' });

    const result = await call();

    expect(result.isError).toBe(true);
    expect((result.content[0] as { text: string }).text).toContain(
      'archive is append-only',
    );
    expect(mockedManifest).not.toHaveBeenCalled();
  });

  it('surfaces a failed manifest write', async () => {
    mockedManifest.mockResolvedValue({ error: 'row-level security' });

    const result = await call();

    expect(result.isError).toBe(true);
    expect((result.content[0] as { text: string }).text).toContain(
      'row-level security',
    );
  });

  it('records a summary, trimmed, on the manifest', async () => {
    await call({ summary: '  Re-drafted F.12a after a Stage 2 finding. ' });

    expect(mockedManifest).toHaveBeenCalledWith(
      expect.objectContaining({
        summary: 'Re-drafted F.12a after a Stage 2 finding.',
      }),
    );
  });

  it('saves without a summary when the one given is blank', async () => {
    const result = await call({ summary: '   ' });

    expect(result.isError).toBeFalsy();
    expect(mockedManifest).toHaveBeenCalledWith(
      expect.objectContaining({ summary: undefined }),
    );
  });

  it('refuses an overlong summary before authorizing anything', async () => {
    const result = await call({ summary: 'x'.repeat(501) });

    expect(result.isError).toBe(true);
    expect((result.content[0] as { text: string }).text).toContain(
      '500 characters',
    );
    expect(mockedPrepare).not.toHaveBeenCalled();
    expect(mockedManifest).not.toHaveBeenCalled();
  });

  it('stamps the archived revisions and the manifest with one clock reading', async () => {
    await call();

    const { at } = mockedPrepare.mock.calls[0][0] as { at: Date };
    expect(at).toBeInstanceOf(Date);
    expect(mockedManifest).toHaveBeenCalledWith(
      expect.objectContaining({ at }),
    );
  });

  describe('the verdict suggestion', () => {
    const suggestionOf = async (overrides = {}) =>
      JSON.parse(((await call(overrides)).content[0] as { text: string }).text)
        .suggestion;

    it('is absent when the save has no primary deliverable', async () => {
      expect(
        await suggestionOf({
          files: [{ filename: 'notes.md', role: 'supporting' }],
        }),
      ).toBeUndefined();
      expect(mockedWithout).not.toHaveBeenCalled();
    });

    it('says not to ask when every primary already has a verdict', async () => {
      mockedWithout.mockResolvedValue({ without: [] });

      const suggestion = await suggestionOf();

      expect(suggestion.askVerdict).toBe(false);
      expect(suggestion.text).toContain('Do not ask');
    });

    it('names only the primaries still without a verdict, in one suggestion', async () => {
      mockedPrepare.mockResolvedValue({
        uploads: [
          { ...upload, path: 'toh345/stage1/a.docx', filename: 'a.docx' },
          { ...upload, path: 'toh345/stage1/b.docx', filename: 'b.docx' },
        ],
      });
      mockedWithout.mockResolvedValue({
        without: [{ stage: 'stage1', filename: 'b.docx' }],
      });

      const suggestion = await suggestionOf({
        files: [
          { filename: 'a.docx', role: 'primary' },
          { filename: 'b.docx', role: 'primary' },
        ],
      });

      expect(suggestion.askVerdict).toBe(true);
      expect(suggestion.deliverables).toEqual([
        { stage: 'stage1', filename: 'b.docx' },
      ]);
    });

    it('says not to ask, and still saves, when the records cannot be read', async () => {
      mockedWithout.mockResolvedValue({ error: 'storage down' });

      const result = await call();

      expect(result.isError).toBeFalsy();
      expect(
        JSON.parse((result.content[0] as { text: string }).text).suggestion
          .askVerdict,
      ).toBe(false);
    });

    it('still saves when the lookup throws', async () => {
      const logged = jest.spyOn(console, 'error').mockImplementation(() => {
        /* silence */
      });
      mockedWithout.mockRejectedValue(new Error('boom'));

      const result = await call();

      expect(result.isError).toBeFalsy();
      expect(
        JSON.parse((result.content[0] as { text: string }).text).suggestion
          .askVerdict,
      ).toBe(false);
      logged.mockRestore();
    });
  });

  describe('a session note', () => {
    const note = 'toh345_session_20261215-120000_a1b2.md';
    const noteUpload = {
      ...upload,
      path: `toh345/sessions/${note}`,
      filename: note,
      contentType: 'text/markdown',
    };
    const save = (overrides = {}) =>
      call({ stage: 'sessions', files: [{ filename: note }], ...overrides });

    beforeEach(() => {
      mockedPrepare.mockResolvedValue({ uploads: [noteUpload] });
    });

    it('writes records, not a manifest, and returns no suggestion', async () => {
      const result = await save({
        files: [{ filename: note, role: 'primary' }],
      });
      const body = JSON.parse((result.content[0] as { text: string }).text);

      expect(body.suggestion).toBeUndefined();
      expect(body.recordPath).toBe('toh345/sessions/records/saves/x.json');
      expect(mockedManifest).not.toHaveBeenCalled();
      expect(mockedRecords).toHaveBeenCalledWith(
        expect.objectContaining({ userUuid: 'user-uuid', verdicts: [] }),
      );
    });

    it('records each verdict, a session-wide one against the note', async () => {
      await save({
        verdicts: [
          {
            stage: 'stage1',
            filename: 'toh345_stage1.docx',
            value: 'usable with changes',
            source: 'asked',
          },
          { value: 'no answer', source: 'asked' },
        ],
      });

      expect(mockedRecords).toHaveBeenCalledWith(
        expect.objectContaining({
          verdicts: [
            {
              stage: 'stage1',
              filename: 'toh345_stage1.docx',
              value: 'usable with changes',
              source: 'asked',
            },
            {
              stage: 'sessions',
              filename: note,
              value: 'no answer',
              source: 'asked',
            },
          ],
        }),
      );
    });

    it.each([
      [
        'on a stage save',
        { stage: 'stage1', files: [{ filename: 'x.docx' }] },
        'stage `sessions`',
      ],
      [
        'volunteered without words',
        {
          verdicts: [{ value: 'not usable', source: 'volunteered' }],
        },
        'words',
      ],
      [
        'with overlong words',
        {
          verdicts: [
            {
              value: 'not usable',
              source: 'volunteered',
              words: 'x'.repeat(501),
            },
          ],
        },
        '500',
      ],
      [
        'naming a stage but no file',
        {
          verdicts: [{ stage: 'stage1', value: 'no answer', source: 'asked' }],
        },
        'both',
      ],
      [
        'with several notes in one save',
        {
          files: [{ filename: note }, { filename: 'other.md' }],
          verdicts: [{ value: 'no answer', source: 'asked' }],
        },
        'one note',
      ],
      [
        'under the records folder name',
        { files: [{ filename: 'records' }] },
        'records',
      ],
    ])(
      'refuses verdicts %s before authorizing anything',
      async (_, overrides, message) => {
        const result = await save({
          verdicts: [{ value: 'no answer', source: 'asked' }],
          ...overrides,
        });

        expect(result.isError).toBe(true);
        expect((result.content[0] as { text: string }).text).toContain(message);
        expect(mockedPrepare).not.toHaveBeenCalled();
      },
    );

    it('surfaces a failed record write', async () => {
      mockedRecords.mockResolvedValue({
        error: 'Could not record; save again',
      });

      const result = await save();

      expect(result.isError).toBe(true);
      expect((result.content[0] as { text: string }).text).toContain(
        'save again',
      );
    });
  });
});
