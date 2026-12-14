import type { DataClient, TohokuCatalogEntry } from './types';
import { policyVersion } from './harness';
import {
  SESSIONS_BUCKET,
  invalidSessionFilenames,
  readSessionDocument,
  sessionPath,
} from './sessions';
import {
  ARCHIVE_PREFIX,
  archiveObject,
  archivedObjectPath,
  isAlreadyExists,
  listObjects,
  objectExists,
  uploadText,
} from './storage-archive';
import {
  isFindingsIndexName,
  parseFindingsIndex,
  verdictsFilenameFor,
} from './stage2-findings';
import type { Stage2Finding } from './stage2-findings';

/** An editor's judgement of one Stage 2 finding. */
export const STAGE2_VERDICTS = ['accepted', 'rejected', 'modified'] as const;
export type Stage2VerdictValue = (typeof STAGE2_VERDICTS)[number];

/** The longest reason a verdict may carry, in characters. */
export const STAGE2_VERDICT_REASON_LIMIT = 500;

/**
 * A recorded verdict. Category and confidence are copied from the index row,
 * `indexRevision` is the sha256 of the index text it was given against, and
 * `savedAt` and `userUuid` come from the server, never from the agent.
 */
export type Stage2Verdict = Stage2Finding & {
  verdict: Stage2VerdictValue;
  reason?: string;
  indexRevision: string;
  savedAt: string;
  userUuid: string;
};

export type Stage2VerdictsFile = {
  version: 1;
  toh: string;
  findingsIndex: string;
  verdicts: Stage2Verdict[];
};

/** A verdict as an editor gives it. */
export type Stage2VerdictInput = {
  section: string;
  item: number;
  verdict: Stage2VerdictValue;
  reason?: string;
};

const isString = (value: unknown): value is string => typeof value === 'string';

const isVerdict = (value: unknown): value is Stage2Verdict => {
  const v = value as Record<string, unknown> | null;
  return (
    !!v &&
    typeof v === 'object' &&
    isString(v['section']) &&
    Number.isInteger(v['item']) &&
    isString(v['category']) &&
    isString(v['confidence']) &&
    STAGE2_VERDICTS.includes(v['verdict'] as Stage2VerdictValue) &&
    (v['reason'] === undefined || isString(v['reason'])) &&
    isString(v['indexRevision']) &&
    isString(v['savedAt']) &&
    isString(v['userUuid'])
  );
};

/** A verdicts file's contents, or `undefined` when it is not one. */
export const parseVerdictsFile = (
  content: string,
): Stage2VerdictsFile | undefined => {
  try {
    const file = JSON.parse(content) as Record<string, unknown> | null;
    if (
      !file ||
      file['version'] !== 1 ||
      !isString(file['toh']) ||
      !isString(file['findingsIndex']) ||
      !Array.isArray(file['verdicts']) ||
      !file['verdicts'].every(isVerdict)
    ) {
      return undefined;
    }
    return file as Stage2VerdictsFile;
  } catch {
    return undefined;
  }
};

const verdictKey = (v: {
  indexRevision: string;
  section: string;
  item: number;
}) => `${v.indexRevision}\u0000${v.section.toLowerCase()}\u0000${v.item}`;

/** The live filenames in a work's `stage2` folder, or an error. */
export const listStage2Files = async ({
  client,
  toh,
}: {
  client: DataClient;
  toh: TohokuCatalogEntry;
}): Promise<{ filenames?: string[]; error?: string }> => {
  const prefix = `${toh}/stage2`;
  const paths = await listObjects({
    client,
    bucket: SESSIONS_BUCKET,
    prefix,
    maxDepth: 1,
  });
  if (!paths) return { error: `could not list ${prefix}` };
  return { filenames: paths.map((path) => path.slice(prefix.length + 1)) };
};

/** A findings index read and parsed, with the revision verdicts refer to. */
export type Stage2Index = {
  findingsIndex: string;
  findings: Stage2Finding[];
  revision: string;
};

/** Reads and parses one findings index. */
export const readStage2Index = async ({
  client,
  toh,
  findingsIndex,
}: {
  client: DataClient;
  toh: TohokuCatalogEntry;
  findingsIndex: string;
}): Promise<{ index?: Stage2Index; error?: string }> => {
  const path = sessionPath({ toh, stage: 'stage2', filename: findingsIndex });
  const read = await readSessionDocument({ client, path });
  if ('missing' in read) return { error: `${path} is not saved` };
  if ('error' in read)
    return { error: `could not read ${path} (${read.error})` };
  if (!('content' in read.document)) {
    return { error: `${path} is not text` };
  }
  const content = read.document.content;
  const findings = parseFindingsIndex(content);
  if (!findings) {
    return { error: `${path} has no table with Section and Item columns` };
  }
  return {
    index: { findingsIndex, findings, revision: await policyVersion(content) },
  };
};

/**
 * Reads the verdicts file beside an index. An absent file is an empty one; a
 * file that is there but cannot be read or parsed is an error.
 */
export const readVerdictsFile = async ({
  client,
  toh,
  findingsIndex,
}: {
  client: DataClient;
  toh: TohokuCatalogEntry;
  findingsIndex: string;
}): Promise<{ path: string; file?: Stage2VerdictsFile; error?: string }> => {
  const path = sessionPath({
    toh,
    stage: 'stage2',
    filename: verdictsFilenameFor(findingsIndex),
  });
  const read = await readSessionDocument({ client, path });
  if ('missing' in read) {
    return { path, file: { version: 1, toh, findingsIndex, verdicts: [] } };
  }
  if ('error' in read)
    return { path, error: `could not read it (${read.error})` };
  const file =
    'content' in read.document
      ? parseVerdictsFile(read.document.content)
      : undefined;
  return file ? { path, file } : { path, error: 'it is not a verdicts file' };
};

/** How many seconds past the save an archive copy may be stamped. */
const ARCHIVE_ATTEMPTS = 10;

/**
 * Archives the live verdicts file before it is replaced. Archive stamps are
 * whole seconds and the archive is append-only, so a save within the same
 * second as the last takes the next free stamp rather than failing.
 */
const archiveVerdicts = async ({
  client,
  path,
  at,
}: {
  client: DataClient;
  path: string;
  at: Date;
}): Promise<{ archivedPath?: string; error?: string }> => {
  const present = await objectExists({ client, bucket: SESSIONS_BUCKET, path });
  if (present.error) {
    return {
      error: `could not check whether ${path} exists (${present.error})`,
    };
  }
  if (!present.exists) return {};

  const taken = await listObjects({
    client,
    bucket: SESSIONS_BUCKET,
    prefix: `${ARCHIVE_PREFIX}/${path}`,
    maxDepth: 1,
  });
  if (!taken) return { error: `could not list the archive of ${path}` };

  for (let attempt = 0; attempt < ARCHIVE_ATTEMPTS; attempt++) {
    const stamp = new Date(at.getTime() + attempt * 1000);
    if (taken.includes(archivedObjectPath({ path, at: stamp }))) continue;
    const archive = await archiveObject({
      client,
      bucket: SESSIONS_BUCKET,
      path,
      at: stamp,
    });
    if (archive.archived) return { archivedPath: archive.path };
    if (!isAlreadyExists({ message: archive.error })) {
      return { error: `could not archive ${path} (${archive.error})` };
    }
  }
  return { error: `could not archive ${path}: no free archive stamp` };
};

/** Picks the findings index a call refers to, or explains why it can't. */
const chooseIndex = (
  filenames: string[],
  requested: string | undefined,
  toh: string,
): { findingsIndex?: string; error?: string } => {
  const indexes = filenames.filter(isFindingsIndexName);
  if (requested) {
    if (invalidSessionFilenames([requested]).length) {
      return { error: `${requested} is not a filename.` };
    }
    return indexes.includes(requested)
      ? { findingsIndex: requested }
      : {
          error: `${toh} has no Stage 2 findings index named ${requested}${indexes.length ? `; it has ${indexes.join(', ')}` : ''}.`,
        };
  }
  if (indexes.length === 1) return { findingsIndex: indexes[0] };
  return indexes.length
    ? {
        error: `${toh} has more than one Stage 2 findings index (${indexes.join(', ')}); name one in findingsIndex.`,
      }
    : { error: `${toh} has no saved Stage 2 findings index.` };
};

/** Every reason the given verdicts cannot be recorded against `findings`. */
const verdictProblems = (
  findingsIndex: string,
  findings: Stage2Finding[],
  inputs: Stage2VerdictInput[],
) => {
  const sections = [...new Set(findings.map((f) => f.section))];
  const problems: string[] = [];

  for (const input of inputs) {
    const wanted = input.section.trim().toLowerCase();
    const inSection = findings.filter(
      (f) => f.section.toLowerCase() === wanted,
    );
    const reasonLength = [...(input.reason?.trim() ?? '')].length;
    if (reasonLength > STAGE2_VERDICT_REASON_LIMIT) {
      problems.push(
        `The reason for ${input.section} ${input.item} is ${reasonLength} characters; the limit is ${STAGE2_VERDICT_REASON_LIMIT}.`,
      );
    }
    if (!inSection.length) {
      problems.push(
        `${findingsIndex} has no section "${input.section}"; its sections are ${sections.join(', ') || 'none'}.`,
      );
      continue;
    }
    if (!inSection.some((f) => f.item === input.item)) {
      const largest = Math.max(...inSection.map((f) => f.item));
      problems.push(
        `There is no ${inSection[0].section} ${input.item}: ${inSection[0].section} runs to item ${largest} in ${findingsIndex}.`,
      );
    }
  }
  return problems;
};

export type RecordedStage2Verdicts = {
  toh: string;
  findingsIndex: string;
  verdictsFile: string;
  indexRevision: string;
  recorded: Stage2Verdict[];
  replaced: number;
  archivedPath?: string;
};

/**
 * Records verdicts against a work's current findings index. Every verdict is
 * checked before anything is written, so one bad verdict saves none. Stored
 * verdicts are kept unless a new one has the same index revision, section and
 * item; the file being replaced is archived first. Neither the index, the
 * report nor the stage manifest is touched.
 */
export const recordStage2Verdicts = async ({
  client,
  toh,
  findingsIndex: requested,
  verdicts: inputs,
  userUuid,
  at = new Date(),
}: {
  client: DataClient;
  toh: TohokuCatalogEntry;
  findingsIndex?: string;
  verdicts: Stage2VerdictInput[];
  userUuid: string;
  at?: Date;
}): Promise<{ recorded?: RecordedStage2Verdicts; error?: string }> => {
  const listed = await listStage2Files({ client, toh });
  if (!listed.filenames) {
    return {
      error: `Could not see ${toh}'s Stage 2 documents (${listed.error}).`,
    };
  }
  const chosen = chooseIndex(listed.filenames, requested, toh);
  if (!chosen.findingsIndex) return { error: chosen.error };
  const findingsIndex = chosen.findingsIndex;

  const { index, error: indexError } = await readStage2Index({
    client,
    toh,
    findingsIndex,
  });
  if (!index) return { error: `Nothing was saved: ${indexError}.` };

  const problems = verdictProblems(findingsIndex, index.findings, inputs);
  if (problems.length) {
    return { error: `${problems.join(' ')} Nothing was saved.` };
  }

  const stored = await readVerdictsFile({ client, toh, findingsIndex });
  if (!stored.file) {
    return {
      error: `${stored.path} exists but ${stored.error}, so it was not overwritten. Nothing was saved.`,
    };
  }

  const savedAt = at.toISOString();
  const recorded = inputs.map((input): Stage2Verdict => {
    const finding = index.findings.find(
      (f) =>
        f.section.toLowerCase() === input.section.trim().toLowerCase() &&
        f.item === input.item,
    ) as Stage2Finding;
    const reason = input.reason?.trim();
    return {
      ...finding,
      verdict: input.verdict,
      ...(reason ? { reason } : {}),
      indexRevision: index.revision,
      savedAt,
      userUuid,
    };
  });

  // Later verdicts in one call win over earlier ones for the same finding.
  const incoming = new Map(recorded.map((v) => [verdictKey(v), v]));
  const kept = stored.file.verdicts.filter((v) => !incoming.has(verdictKey(v)));
  const replaced = stored.file.verdicts.length - kept.length;

  const archive = await archiveVerdicts({ client, path: stored.path, at });
  if (archive.error) {
    return { error: `Nothing was saved: ${archive.error}.` };
  }

  const file: Stage2VerdictsFile = {
    version: 1,
    toh,
    findingsIndex,
    verdicts: [...kept, ...incoming.values()],
  };
  const written = await uploadText({
    client,
    bucket: SESSIONS_BUCKET,
    path: stored.path,
    content: JSON.stringify(file, null, 2),
  });
  if (!written.written) {
    return {
      error: `Could not write ${stored.path} (${written.error}). No verdict was saved; the file is as it was.`,
    };
  }

  return {
    recorded: {
      toh,
      findingsIndex,
      verdictsFile: stored.path,
      indexRevision: index.revision,
      recorded: [...incoming.values()],
      replaced,
      ...(archive.archivedPath ? { archivedPath: archive.archivedPath } : {}),
    },
  };
};
