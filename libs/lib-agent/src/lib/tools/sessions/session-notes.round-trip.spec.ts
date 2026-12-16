/**
 * Session notes round trips: real data-access storage code over an in-memory
 * storage client; only the database-backed helpers are stubbed.
 */
import { hasPermission, resolveToh } from '@eightyfourthousand/data-access';
import { createWriteSessionDocumentsTool } from './write-session-documents';
import { createReadSessionDocumentsTool } from './read-session-documents';
import {
  FAKE_DATE_ONLY,
  FakeStorage,
  createHarness,
  invoke,
  jsonOf,
  textOf,
} from './session-history.fake-storage';

jest.mock('@eightyfourthousand/data-access', () => ({
  ...jest.requireActual('@eightyfourthousand/data-access'),
  hasPermission: jest.fn(),
  resolveToh: jest.fn(),
}));

const T0 = new Date('2026-12-15T12:00:00.000Z');
const ANN = '11111111-1111-4111-8111-111111111111';
const BEN = '22222222-2222-4222-8222-222222222222';
const NOTE_A = 'toh345_session_20261215-120000_a1b2.md';
const NOTE_B = 'toh345_session_20261215-120000_c3d4.md';
const DRAFT = { stage: 'stage1', filename: 'toh345_stage1.docx' };

describe('session notes round trip', () => {
  let storage: FakeStorage;
  const harnessFor = (user: string) =>
    createHarness({
      storage,
      readTool: createReadSessionDocumentsTool(storage.client),
      writeTool: createWriteSessionDocumentsTool(storage.client, user),
    });

  beforeEach(() => {
    jest.useFakeTimers({ now: T0, doNotFake: [...FAKE_DATE_ONLY] });
    jest.mocked(hasPermission).mockResolvedValue(true);
    jest
      .mocked(resolveToh)
      .mockResolvedValue([{ workUuid: 'work-uuid' }] as unknown as Awaited<
        ReturnType<typeof resolveToh>
      >);
    storage = new FakeStorage();
    clock = T0.getTime();
  });

  afterEach(() => jest.useRealTimers());

  const saveDraft = (user: string) =>
    harnessFor(user).save({
      stage: 'stage1',
      files: [{ filename: DRAFT.filename, role: 'primary' }],
    });

  const saveNote = (
    user: string,
    filename: string,
    verdicts: Record<string, unknown>[] = [],
  ) =>
    invoke(createWriteSessionDocumentsTool(storage.client, user), {
      toh: 'toh345',
      stage: 'sessions',
      files: [{ filename }],
      verdicts,
    }).then((result) => {
      if (!result.isError) {
        for (const u of jsonOf<{ uploads: { path: string }[] }>(result)
          .uploads) {
          storage.put(u.path, '# Session note');
        }
      }
      return result;
    });

  // A re-save of one path inside the same second collides at its archive copy.
  let clock = T0.getTime();
  const later = () => jest.setSystemTime((clock += 60_000));

  const suggestionOf = async (user: string) => {
    later();
    return jsonOf((await saveDraft(user)).result).suggestion;
  };

  const readNotes = async () =>
    jsonOf(await harnessFor(ANN).read({ stage: 'sessions' }));

  it('asks once per user and deliverable, across sessions', async () => {
    expect(await suggestionOf(ANN)).toMatchObject({
      askVerdict: true,
      deliverables: [DRAFT],
    });

    await saveNote(ANN, NOTE_A, [
      { ...DRAFT, value: 'no answer', source: 'asked' },
    ]);

    // The same deliverable, re-saved with new content in a later session.
    expect(await suggestionOf(ANN)).toMatchObject({ askVerdict: false });
    // Another user who saves it is asked once themselves.
    expect(await suggestionOf(BEN)).toMatchObject({ askVerdict: true });
  });

  it('keeps two notes saved at the same moment, each with its who, when and verdicts', async () => {
    const [a, b] = await Promise.all([
      saveNote(ANN, NOTE_A, [
        { ...DRAFT, value: 'usable as is', source: 'asked' },
      ]),
      saveNote(BEN, NOTE_B, [
        {
          ...DRAFT,
          value: 'not usable',
          source: 'volunteered',
          words: 'This draft drops half of F.3.',
        },
      ]),
    ]);
    expect([a.isError, b.isError]).toEqual([undefined, undefined]);

    const body = await readNotes();
    expect(body.notes).toEqual([
      expect.objectContaining({
        filename: NOTE_A,
        userUuid: ANN,
        timestamp: T0.toISOString(),
      }),
      expect.objectContaining({
        filename: NOTE_B,
        userUuid: BEN,
        timestamp: T0.toISOString(),
      }),
    ]);
    expect(body.verdicts).toHaveLength(2);
    expect(body.verdicts).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          ...DRAFT,
          value: 'usable as is',
          source: 'asked',
          note: NOTE_A,
          userUuid: ANN,
        }),
        expect.objectContaining({
          ...DRAFT,
          value: 'not usable',
          source: 'volunteered',
          words: 'This draft drops half of F.3.',
          note: NOTE_B,
          userUuid: BEN,
        }),
      ]),
    );
  });

  it('keeps a verdict when its note is replaced', async () => {
    await saveNote(ANN, NOTE_A, [
      { ...DRAFT, value: 'usable with changes', source: 'asked' },
    ]);
    later();
    const again = await saveNote(ANN, NOTE_A);

    expect(jsonOf(again).uploads[0].archivedPath).toContain(
      `archive/toh345/sessions/${NOTE_A}/`,
    );
    const body = await readNotes();
    expect(body.notes[0].saves).toHaveLength(2);
    expect(body.verdicts).toEqual([
      expect.objectContaining({ value: 'usable with changes' }),
    ]);
  });

  it('leaves notes out of a read and a history that name no stage', async () => {
    await saveDraft(ANN);
    const listed = jsonOf(await harnessFor(ANN).read({}));
    const history = jsonOf(await harnessFor(ANN).history());

    await saveNote(ANN, NOTE_A, [
      { ...DRAFT, value: 'usable as is', source: 'asked' },
    ]);

    expect(jsonOf(await harnessFor(ANN).read({}))).toEqual(listed);
    expect(jsonOf(await harnessFor(ANN).history())).toEqual(history);
  });

  it('refuses a history of the notes, pointing to the plain read', async () => {
    const result = await harnessFor(ANN).history({ stage: 'sessions' });

    expect(result.isError).toBe(true);
    expect(textOf(result)).toContain('without `history`');
  });

  it.each([
    'records',
    'records/saves/forged.json',
    `records/verdicts/${ANN}/stage1/toh345_stage1.docx/forged.json`,
  ])('gives the agent no way to write %s', async (filename) => {
    const result = await saveNote(ANN, filename);

    expect(result.isError).toBe(true);
    expect(storage.signedUploads).toEqual([]);
    expect(storage.paths('toh345/')).toEqual([]);
  });

  it('reports a verdict record of the wrong shape rather than listing it', async () => {
    await saveNote(ANN, NOTE_A, [
      { ...DRAFT, value: 'usable as is', source: 'asked' },
    ]);
    const [record] = storage.paths('toh345/sessions/records/verdicts/');
    storage.put(record, '{}');

    const result = await harnessFor(ANN).read({ stage: 'sessions' });

    expect(result.isError).toBe(true);
  });

  it('reports unreadable records rather than no notes', async () => {
    await saveNote(ANN, NOTE_A);
    const [record] = storage.paths('toh345/sessions/records/saves/');
    storage.put(record, 'not json');

    const result = await harnessFor(ANN).read({ stage: 'sessions' });

    expect(result.isError).toBe(true);
  });
});
