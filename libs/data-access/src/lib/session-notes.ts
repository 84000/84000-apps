import type { DataClient, TohokuCatalogEntry } from './types';
import {
  SESSIONS_BUCKET,
  SESSION_NOTES_FOLDER,
  readSessionDocument,
} from './sessions';
import type { ManifestFile, SessionStage } from './sessions';
import { listObjects, uploadText } from './storage-archive';

/**
 * Session notes and their verdicts. A note's who, when and verdicts are kept in
 * records written under new keys without upsert, not in a manifest, so no save
 * can drop or overwrite what another recorded:
 * `<toh>/sessions/records/saves/<name>.json`, one per save, and
 * `<toh>/sessions/records/verdicts/<user>/<stage>/<filename>/<name>.json`, one
 * per verdict, so a user's verdict on a deliverable is one listing away.
 */

/** The answers a verdict can carry. `no answer` stops the question too. */
export const SESSION_VERDICTS = [
  'usable as is',
  'usable with changes',
  'not usable',
  'no answer',
] as const;
export type SessionVerdictValue = (typeof SESSION_VERDICTS)[number];

/** `asked`: the user answered the question. `volunteered`: they said it unprompted. */
export const VERDICT_SOURCES = ['asked', 'volunteered'] as const;
export type VerdictSource = (typeof VERDICT_SOURCES)[number];

/** The longest quotation of the user's words a verdict keeps, in characters. */
export const VERDICT_WORDS_LIMIT = 500;

/** The folder name in `sessions` that holds the records; no note may take it. */
export const SESSION_RECORDS_NAME = 'records';

/** A deliverable, named the only way the server can see it. */
export type VerdictDeliverable = { stage: SessionStage; filename: string };

export type VerdictInput = VerdictDeliverable & {
  value: SessionVerdictValue;
  source: VerdictSource;
  words?: string;
};

export type SessionVerdict = VerdictInput & {
  toh: string;
  /** The note the verdict was saved with. */
  note: string;
  userUuid: string;
  timestamp: string;
};

export type NoteSaveFile = ManifestFile & { previousVersionPath?: string };

/** One save to the `sessions` folder, as the server recorded it. */
export type NoteSaveRecord = {
  toh: string;
  workUuid?: string;
  stage: typeof SESSION_NOTES_FOLDER;
  files: NoteSaveFile[];
  model?: { name: string; version?: string };
  summary?: string;
  userUuid: string;
  timestamp: string;
};

/** A live note, with every save of it the records hold, newest first. */
export type SessionNote = {
  filename: string;
  path: string;
  /** Who saved it last, and when; absent when no record of it was found. */
  userUuid?: string;
  timestamp?: string;
  saves: { userUuid: string; timestamp: string }[];
};

const recordsPrefix = (toh: TohokuCatalogEntry) =>
  `${toh}/${SESSION_NOTES_FOLDER}/${SESSION_RECORDS_NAME}`;
const savesPrefix = (toh: TohokuCatalogEntry) => `${recordsPrefix(toh)}/saves`;
const verdictsPrefix = (toh: TohokuCatalogEntry) =>
  `${recordsPrefix(toh)}/verdicts`;

const verdictFolder = ({
  toh,
  userUuid,
  stage,
  filename,
}: VerdictDeliverable & { toh: TohokuCatalogEntry; userUuid: string }) =>
  `${verdictsPrefix(toh)}/${userUuid}/${stage}/${filename}`;

/** `20261215T120000.123Z_k3x9q2`: sorts by time; the random part keeps keys apart. */
const recordName = (at: Date) =>
  `${at.toISOString().replace(/[-:]/g, '')}_${Math.random()
    .toString(36)
    .slice(2, 8)
    .padEnd(6, '0')}.json`;

/**
 * Records one save of notes and each verdict passed with it. Repeating a failed
 * save loses nothing, though records written before the failure are then
 * listed twice.
 */
export const writeSessionNoteRecords = async ({
  client,
  toh,
  workUuid,
  files,
  model,
  summary,
  verdicts,
  userUuid,
  at = new Date(),
}: {
  client: DataClient;
  toh: TohokuCatalogEntry;
  workUuid?: string;
  files: NoteSaveFile[];
  model?: { name: string; version?: string };
  summary?: string;
  verdicts: VerdictInput[];
  userUuid: string;
  at?: Date;
}): Promise<{ path?: string; error?: string }> => {
  const timestamp = at.toISOString();
  const note = files[0]?.filename ?? '';

  const record: NoteSaveRecord = {
    toh,
    ...(workUuid ? { workUuid } : {}),
    stage: SESSION_NOTES_FOLDER,
    files,
    ...(model ? { model } : {}),
    ...(summary ? { summary } : {}),
    userUuid,
    timestamp,
  };

  const writes = [
    { path: `${savesPrefix(toh)}/${recordName(at)}`, content: record },
    ...verdicts.map((verdict) => ({
      path: `${verdictFolder({ toh, userUuid, ...verdict })}/${recordName(at)}`,
      content: {
        toh,
        stage: verdict.stage,
        filename: verdict.filename,
        value: verdict.value,
        source: verdict.source,
        ...(verdict.words ? { words: verdict.words } : {}),
        note,
        userUuid,
        timestamp,
      } satisfies SessionVerdict,
    })),
  ];

  const results = await Promise.all(
    writes.map(({ path, content }) =>
      uploadText({
        client,
        bucket: SESSIONS_BUCKET,
        path,
        content: JSON.stringify(content, null, 2),
        upsert: false,
      }),
    ),
  );

  const failed = results.find((result) => !result.written);
  if (failed) {
    return {
      error: `Could not record the save (${failed.error}). Nothing already saved is lost; save again`,
    };
  }

  return { path: writes[0].path };
};

/**
 * Which of these deliverables the user has no verdict (and no `no answer`) for.
 * One listing per deliverable. A listing that fails is an error, never "none",
 * because a caller reading it as "none" would ask the user again.
 */
export const deliverablesWithoutVerdict = async ({
  client,
  toh,
  userUuid,
  deliverables,
}: {
  client: DataClient;
  toh: TohokuCatalogEntry;
  userUuid: string;
  deliverables: VerdictDeliverable[];
}): Promise<{ without?: VerdictDeliverable[]; error?: string }> => {
  const listings = await Promise.all(
    deliverables.map((deliverable) =>
      listObjects({
        client,
        bucket: SESSIONS_BUCKET,
        prefix: verdictFolder({ toh, userUuid, ...deliverable }),
        maxDepth: 1,
      }),
    ),
  );

  if (listings.some((paths) => !paths)) {
    return { error: 'could not read the verdict records' };
  }

  return {
    without: deliverables.filter((_, i) => !listings[i]?.length),
  };
};

/** Lists and parses every record under a prefix; any failure fails the read. */
const readRecords = async <T>({
  client,
  prefix,
  maxDepth,
}: {
  client: DataClient;
  prefix: string;
  maxDepth: number;
}): Promise<{ records?: T[]; error?: string }> => {
  const paths = await listObjects({
    client,
    bucket: SESSIONS_BUCKET,
    prefix,
    maxDepth,
  });
  if (!paths) return { error: `could not list ${prefix}` };

  const reads = await Promise.all(
    paths.map((path) => readSessionDocument({ client, path })),
  );

  const records: T[] = [];
  for (const [i, read] of reads.entries()) {
    if (!('document' in read) || !('content' in read.document)) {
      return { error: `could not read ${paths[i]}` };
    }
    try {
      records.push(JSON.parse(read.document.content) as T);
    } catch {
      return { error: `${paths[i]} is not a valid record` };
    }
  }
  return { records };
};

const newestFirst = (a: { timestamp: string }, b: { timestamp: string }) =>
  Date.parse(b.timestamp) - Date.parse(a.timestamp);

/** Every save of notes to a work, newest first. */
const readNoteSaves = async ({
  client,
  toh,
}: {
  client: DataClient;
  toh: TohokuCatalogEntry;
}) => {
  const { records, error } = await readRecords<NoteSaveRecord>({
    client,
    prefix: savesPrefix(toh),
    maxDepth: 1,
  });
  if (!records) return { error };

  const valid = records.every(
    (r) => Array.isArray(r.files) && !Number.isNaN(Date.parse(r.timestamp)),
  );
  if (!valid) return { error: `a save record of ${toh} is not valid` };

  return { saves: records.sort(newestFirst) };
};

/**
 * A work's session notes, each with who saved it and when, and every verdict
 * recorded with them, newest first. A read that cannot be completed is an
 * error, never a shorter list.
 */
export const readSessionNotes = async ({
  client,
  toh,
}: {
  client: DataClient;
  toh: TohokuCatalogEntry;
}): Promise<{
  notes?: SessionNote[];
  verdicts?: SessionVerdict[];
  error?: string;
}> => {
  const [live, saved, recorded] = await Promise.all([
    listObjects({
      client,
      bucket: SESSIONS_BUCKET,
      prefix: `${toh}/${SESSION_NOTES_FOLDER}`,
      maxDepth: 1,
    }),
    readNoteSaves({ client, toh }),
    // verdicts/<user>/<stage>/<filename>/<record>: four listing levels.
    readRecords<SessionVerdict>({
      client,
      prefix: verdictsPrefix(toh),
      maxDepth: 4,
    }),
  ]);

  if (!live) return { error: `could not list the session notes of ${toh}` };
  if (!saved.saves) return { error: saved.error };
  if (!recorded.records) return { error: recorded.error };
  const validVerdicts = recorded.records.every(
    (v) =>
      typeof v.value === 'string' &&
      typeof v.stage === 'string' &&
      typeof v.filename === 'string' &&
      typeof v.userUuid === 'string' &&
      !Number.isNaN(Date.parse(v.timestamp)),
  );
  if (!validVerdicts)
    return { error: `a verdict record of ${toh} is not valid` };

  const notes = live.map((path): SessionNote => {
    const filename = path.slice(path.lastIndexOf('/') + 1);
    const saves = (saved.saves ?? [])
      .filter((save) => save.files.some((f) => f.filename === filename))
      .map(({ userUuid, timestamp }) => ({ userUuid, timestamp }));
    return {
      filename,
      path,
      ...(saves[0] ? saves[0] : {}),
      saves,
    };
  });

  return { notes, verdicts: recorded.records.sort(newestFirst) };
};
