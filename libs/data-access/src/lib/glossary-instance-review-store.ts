import {
  GLOSSARY_INSTANCE_REVIEW_STAGE,
  glossaryInstanceReviewFile,
} from './glossary/instances/review-types';
import { SESSIONS_BUCKET, readSessionDocument, sessionPath } from './sessions';
import {
  ARCHIVE_PREFIX,
  archiveIfPresent,
  listObjects,
  objectExists,
  uploadText,
} from './storage-archive';
import type { DataClient, TohokuCatalogEntry } from './types';

/** Where a work's glossary-instance review document lives. */
export const glossaryInstanceReviewPath = (toh: TohokuCatalogEntry) =>
  sessionPath({
    toh,
    stage: GLOSSARY_INSTANCE_REVIEW_STAGE,
    filename: glossaryInstanceReviewFile(toh),
  });

/** The append-only folder holding every saved revision of a work's review. */
export const glossaryInstanceReviewRevisionsFolder = (
  toh: TohokuCatalogEntry,
) => `${ARCHIVE_PREFIX}/${glossaryInstanceReviewPath(toh)}/revisions`;

const REVISION_DIGITS = 9;

/**
 * A revision's claim: `<revision>-<hash of the content it replaced>.json`.
 * Storage creates a key at most once, so two saves from the same content race
 * for one key and exactly one wins.
 */
const claimName = (revision: number, base: string) =>
  `${String(revision).padStart(REVISION_DIGITS, '0')}-${base}.json`;

const hashText = async (text: string) => {
  const digest = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(text),
  );
  return [...new Uint8Array(digest).slice(0, 8)]
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
};

/** The chain's start when there is no live document. */
const NO_DOCUMENT = { text: '', revision: 0 };

/** A stored review: its parsed JSON, its revision and its exact text. */
export interface StoredGlossaryInstanceReview {
  document: unknown;
  revision: number;
  text: string;
}

/** Reading a review: found, absent, or a failure that is not absence. */
export type GlossaryInstanceReviewRead =
  | { stored: StoredGlossaryInstanceReview }
  | { missing: true }
  | { error: string };

const revisionOf = (document: unknown) => {
  const revision = (document as { revision?: unknown } | null)?.revision;
  return typeof revision === 'number' && Number.isInteger(revision)
    ? revision
    : 0;
};

const readPath = async (
  client: DataClient,
  path: string,
): Promise<GlossaryInstanceReviewRead> => {
  const read = await readSessionDocument({ client, path });
  if ('missing' in read) return read;
  if ('error' in read) return read;
  if (!('content' in read.document)) {
    return { error: `${path} is not a text document.` };
  }
  const text = read.document.content;
  try {
    const document = JSON.parse(text) as unknown;
    return { stored: { document, revision: revisionOf(document), text } };
  } catch {
    return { error: `${path} is not valid JSON.` };
  }
};

/** Reads a work's live review document. */
export const readGlossaryInstanceReview = ({
  client,
  toh,
}: {
  client: DataClient;
  toh: TohokuCatalogEntry;
}) => readPath(client, glossaryInstanceReviewPath(toh));

/** The outcome of a store: the new revision, a conflict, or a failure. */
export type GlossaryInstanceReviewStore =
  | { revision: number }
  | { conflict: true; revision: number }
  | { error: string };

/**
 * Brings the live document up to the newest claim in the chain that starts
 * at `from` (the live content, or none): each claim holds the bytes its save
 * writes, so a save that claimed but did not land, or landed late over a
 * newer one, is completed. Returns the revision the live document now holds.
 */
const catchUp = async (
  client: DataClient,
  toh: TohokuCatalogEntry,
  from: { text: string; revision: number },
): Promise<{ revision: number } | { error: string }> => {
  const path = glossaryInstanceReviewPath(toh);
  const folder = glossaryInstanceReviewRevisionsFolder(toh);
  let current = from;
  // Each pass follows one claim made from the content now live.
  for (;;) {
    const base = await hashText(current.text);
    const claim = await readPath(
      client,
      `${folder}/${claimName(current.revision + 1, base)}`,
    );
    if ('missing' in claim) return { revision: current.revision };
    if ('error' in claim) return claim;
    const written = await uploadText({
      client,
      bucket: SESSIONS_BUCKET,
      path,
      content: claim.stored.text,
    });
    if (!written.written) {
      return { error: written.error ?? `Could not update ${path}.` };
    }
    current = claim.stored;
  }
};

/**
 * Keeps the content a first save replaces when no save made it: the document
 * as eft wrote it. Later contents are each kept by their own claim.
 */
const keepUnclaimedBase = async (
  client: DataClient,
  toh: TohokuCatalogEntry,
  live: StoredGlossaryInstanceReview,
) => {
  const folder = glossaryInstanceReviewRevisionsFolder(toh);
  const claims = await listObjects({
    client,
    bucket: SESSIONS_BUCKET,
    prefix: folder,
    maxDepth: 1,
  });
  if (!claims) return { error: `Could not list ${folder}.` };
  const prefix = `${folder}/${String(live.revision).padStart(REVISION_DIGITS, '0')}-`;
  if (claims.some((p) => p.startsWith(prefix))) return {};
  const archived = await archiveIfPresent({
    client,
    bucket: SESSIONS_BUCKET,
    path: glossaryInstanceReviewPath(toh),
  });
  // A copy already taken this second is a copy of this same content.
  if (archived.error && !/already exists|duplicate/i.test(archived.error)) {
    return archived;
  }
  return {};
};

/**
 * Stores `document` as the next revision of a work's review, if `expected`
 * is the revision stored now; otherwise reports a conflict naming it. A
 * missing document is revision 0. The stored document carries the new
 * revision, which is returned.
 *
 * The revision is claimed first with a create-only write to the append-only
 * archive, keyed by revision and the content it replaces, so of two saves
 * naming the same revision only one can claim it. The live document is
 * written after, then brought up to any later claim; a save that claimed but
 * did not land is completed by the next save that finds its claim. A read
 * between a late write and its catch-up can see the older revision.
 */
export const storeGlossaryInstanceReview = async ({
  client,
  toh,
  expected,
  document,
}: {
  client: DataClient;
  toh: TohokuCatalogEntry;
  expected: number;
  document: Record<string, unknown>;
}): Promise<GlossaryInstanceReviewStore> => {
  const path = glossaryInstanceReviewPath(toh);
  const read = await readGlossaryInstanceReview({ client, toh });
  if ('error' in read) return read;
  const live = 'stored' in read ? read.stored : undefined;
  const current = live?.revision ?? 0;
  if (current !== expected) return { conflict: true, revision: current };

  if (live) {
    const kept = await keepUnclaimedBase(client, toh, live);
    if (kept.error) return { error: kept.error };
  }

  const revision = expected + 1;
  const text = JSON.stringify({ ...document, revision });
  const base = await hashText(live?.text ?? '');
  const claimPath = `${glossaryInstanceReviewRevisionsFolder(toh)}/${claimName(revision, base)}`;
  const claim = await uploadText({
    client,
    bucket: SESSIONS_BUCKET,
    path: claimPath,
    content: text,
    upsert: false,
  });
  if (!claim.written) {
    // Storage may report a taken key as a conflict or as a refused overwrite.
    const taken =
      claim.exists ||
      (
        await objectExists({
          client,
          bucket: SESSIONS_BUCKET,
          path: claimPath,
        })
      ).exists;
    if (taken) {
      const caught = await catchUp(client, toh, live ?? NO_DOCUMENT);
      if ('error' in caught) return caught;
      return { conflict: true, revision: caught.revision };
    }
    return { error: claim.error ?? `Could not claim revision ${revision}.` };
  }

  const written = await uploadText({
    client,
    bucket: SESSIONS_BUCKET,
    path,
    content: text,
  });
  if (!written.written) {
    return {
      error: `Revision ${revision} was recorded but ${path} was not updated (${written.error}); the next save completes it.`,
    };
  }
  // A save that claimed the next revision while this one was in flight may
  // have landed first; this write would have rolled it back, so restore it.
  await catchUp(client, toh, { text, revision });
  return { revision };
};
