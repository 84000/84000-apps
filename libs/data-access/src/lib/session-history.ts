import type { DataClient, TohokuCatalogEntry } from './types';
import {
  MANIFEST_FILENAME,
  SESSIONS_ARCHIVE_PREFIX,
  PIPELINE_STAGES,
  SESSIONS_BUCKET,
  SESSION_NOTES_FOLDER,
  readSessionDocument,
  sessionPath,
} from './sessions';
import type { ManifestFile, SessionManifest, SessionStage } from './sessions';
import { archiveStamp, listObjects } from './storage-archive';
import { readNoteSaves } from './session-notes';

/**
 * How long before its manifest an older save could have archived its files,
 * when the two took separate clock readings. An archive further back belongs to
 * no recorded save (one that failed before writing its manifest).
 */
const LEGACY_ARCHIVE_WINDOW_MS = 5000;

/** What a history entry says when the save carried no reason. */
export const NO_SUMMARY = 'No summary recorded';

export type SessionHistoryFile = ManifestFile & {
  /** The archived copy of the version this save replaced, when it replaced one. */
  previousVersionPath?: string;
};

/**
 * One `write-session-documents` call, as its manifest recorded it. Recorded
 * when the save was authorized: the uploads themselves are not confirmed.
 */
export type SessionHistoryEntry = {
  timestamp: string;
  stage: SessionStage;
  userUuid: string;
  model?: { name: string; version?: string };
  summary: string;
  files: SessionHistoryFile[];
};

/** `archive/toh345/stage1/x.docx/20261210T120000Z.docx` → `20261210T120000Z`. */
const stampOf = (path: string) => {
  const name = path.slice(path.lastIndexOf('/') + 1);
  const dot = name.indexOf('.');
  return dot === -1 ? name : name.slice(0, dot);
};

const parseManifest = (content: string) => {
  try {
    const manifest = JSON.parse(content) as SessionManifest;
    if (
      !Array.isArray(manifest.files) ||
      Number.isNaN(Date.parse(manifest.timestamp))
    ) {
      return undefined;
    }
    return manifest;
  } catch {
    return undefined;
  }
};

/**
 * Reads one manifest revision. Absence is only acceptable for the live copy —
 * an archived revision that was listed and then cannot be read is a failure.
 */
const readManifest = async ({
  client,
  path,
  live,
}: {
  client: DataClient;
  path: string;
  live: boolean;
}): Promise<{ manifest?: SessionManifest; error?: string }> => {
  const read = await readSessionDocument({ client, path });
  if ('missing' in read) {
    return live ? {} : { error: `${path} was listed but could not be found` };
  }
  if ('error' in read) return { error: `${path} (${read.error})` };
  if (!('content' in read.document)) {
    return { error: `${path} is not a readable manifest` };
  }

  const manifest = parseManifest(read.document.content);
  return manifest ? { manifest } : { error: `${path} is not a valid manifest` };
};

/**
 * A stage's saves, rebuilt from what each save already left: the live manifest
 * is the latest save, and every earlier manifest sits in the append-only
 * archive. Nothing here is written.
 *
 * A manifest carries earlier files forward, so which files a save actually
 * named is recovered from the archive: a file it replaced was archived at the
 * save's own stamp (or, for saves made before the stamps were shared, in the
 * few seconds before its manifest), and a file it added is one the previous
 * manifest did not list.
 */
const stageHistory = async ({
  client,
  toh,
  stage,
}: {
  client: DataClient;
  toh: TohokuCatalogEntry;
  stage: SessionStage;
}): Promise<{ entries?: SessionHistoryEntry[]; error?: string }> => {
  const archivePrefix = `${SESSIONS_ARCHIVE_PREFIX}/${toh}/${stage}`;
  const archived = await listObjects({
    client,
    bucket: SESSIONS_BUCKET,
    prefix: archivePrefix,
  });
  if (!archived) return { error: `could not list ${archivePrefix}` };

  const manifestFolder = `${archivePrefix}/${MANIFEST_FILENAME}/`;
  const revisionsByFile = new Map<string, string[]>();
  const manifestPaths: string[] = [];
  for (const path of archived) {
    if (path.startsWith(manifestFolder)) {
      manifestPaths.push(path);
      continue;
    }
    const filename = path.slice(
      archivePrefix.length + 1,
      path.lastIndexOf('/'),
    );
    revisionsByFile.set(filename, [
      ...(revisionsByFile.get(filename) ?? []),
      path,
    ]);
  }

  const reads = await Promise.all([
    readManifest({
      client,
      path: sessionPath({ toh, stage, filename: MANIFEST_FILENAME }),
      live: true,
    }),
    ...manifestPaths.map((path) => readManifest({ client, path, live: false })),
  ]);
  const failed = reads.find((read) => read.error);
  if (failed) return { error: failed.error };

  // A manifest whose replacement failed to upload is archived again by the
  // next save; it is still one save.
  const seen = new Set<string>();
  const manifests = reads
    .flatMap((read) => (read.manifest ? [read.manifest] : []))
    .filter((manifest) => {
      const key = `${manifest.timestamp} ${manifest.userUuid}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .sort((a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp));

  let previousStamp = '';
  let previousFiles = new Map<string, ManifestFile['role']>();

  const entries = manifests.map((manifest) => {
    const at = Date.parse(manifest.timestamp);
    const stamp = archiveStamp(new Date(at));
    const earliest = archiveStamp(new Date(at - LEGACY_ARCHIVE_WINDOW_MS));

    const files = manifest.files.flatMap((file): SessionHistoryFile[] => {
      const previousVersionPath = (revisionsByFile.get(file.filename) ?? [])
        .filter((revision) => {
          const archivedAt = stampOf(revision);
          return (
            archivedAt > previousStamp &&
            archivedAt >= earliest &&
            archivedAt <= stamp
          );
        })
        .pop();
      const named =
        previousVersionPath || previousFiles.get(file.filename) !== file.role;
      if (!named) return [];
      return [
        {
          filename: file.filename,
          contentType: file.contentType,
          role: file.role,
          ...(previousVersionPath ? { previousVersionPath } : {}),
        },
      ];
    });

    previousStamp = stamp;
    previousFiles = new Map(manifest.files.map((f) => [f.filename, f.role]));

    const summary =
      typeof manifest.summary === 'string' ? manifest.summary.trim() : '';

    return {
      timestamp: manifest.timestamp,
      stage,
      userUuid: manifest.userUuid,
      ...(manifest.model ? { model: manifest.model } : {}),
      summary: summary || NO_SUMMARY,
      files,
    };
  });

  return { entries };
};

/** The saves of session notes, from their records rather than a manifest. */
const noteHistory = async ({
  client,
  toh,
}: {
  client: DataClient;
  toh: TohokuCatalogEntry;
}): Promise<{ entries?: SessionHistoryEntry[]; error?: string }> => {
  const { saves, error } = await readNoteSaves({ client, toh });
  if (!saves) {
    return { error: `Could not read the history of ${toh}: ${error}.` };
  }

  return {
    entries: saves.map((save) => ({
      timestamp: save.timestamp,
      stage: SESSION_NOTES_FOLDER,
      userUuid: save.userUuid,
      ...(save.model ? { model: save.model } : {}),
      summary: save.summary?.trim() || NO_SUMMARY,
      files: save.files,
    })),
  };
};

/**
 * Every save to a work, or to one stage of it, newest first. Session notes are
 * included only when their folder is named. A work with no
 * saves has an empty history; a history that cannot be fully read is an error,
 * never a shorter list.
 */
export const readSessionHistory = async ({
  client,
  toh,
  stage,
}: {
  client: DataClient;
  toh: TohokuCatalogEntry;
  stage?: SessionStage;
}): Promise<{ entries?: SessionHistoryEntry[]; error?: string }> => {
  if (stage === SESSION_NOTES_FOLDER) return noteHistory({ client, toh });

  const results = await Promise.all(
    (stage ? [stage] : PIPELINE_STAGES).map((s) =>
      stageHistory({ client, toh, stage: s }),
    ),
  );

  const failed = results.find((result) => result.error);
  if (failed) {
    return { error: `Could not read the history of ${toh}: ${failed.error}.` };
  }

  const entries = results
    .flatMap((result) => result.entries ?? [])
    .sort(
      (a, b) =>
        Date.parse(b.timestamp) - Date.parse(a.timestamp) ||
        a.stage.localeCompare(b.stage),
    );

  return { entries };
};
