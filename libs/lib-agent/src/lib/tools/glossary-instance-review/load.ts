import type { CallToolResult } from '@modelcontextprotocol/sdk/types';
import type {
  DataClient,
  TohokuCatalogEntry,
} from '@eightyfourthousand/data-access';
import {
  readGlossaryInstanceReview,
  storeGlossaryInstanceReview,
} from '@eightyfourthousand/data-access';
import type { GlossaryInstanceReview } from '@eightyfourthousand/data-access/ops';
import { jsonResult } from '../read/util';
import { checkGlossaryInstanceReview } from './schema';
import { reviewFailure } from './shared';

/** A work's stored review, checked, or the result refusing it. */
export async function loadReview(
  client: DataClient,
  toh: TohokuCatalogEntry,
): Promise<{ review: GlossaryInstanceReview } | { refused: CallToolResult }> {
  const read = await readGlossaryInstanceReview({ client, toh });
  if ('missing' in read) {
    return {
      refused: reviewFailure(
        'missing',
        `${toh} has no glossary-instance review yet. Write one with \`eft glossary instances review\` on a fresh draft snapshot and save it with write-session-documents (stage glossary-instances).`,
      ),
    };
  }
  if ('error' in read) {
    return {
      refused: reviewFailure(
        'error',
        `Could not read the review of ${toh} (${read.error}). It may well exist; do not treat it as missing.`,
      ),
    };
  }
  const checked = checkGlossaryInstanceReview(read.stored.document);
  if ('problems' in checked) {
    return {
      refused: reviewFailure(
        'invalid',
        `The stored review of ${toh} is not a valid review document.`,
        { problems: checked.problems },
      ),
    };
  }
  return { review: checked.review };
}

/**
 * Stores `review` as the revision after `expected`: the new revision, or the
 * conflict or failure as a refusal.
 */
export async function storeReview(
  client: DataClient,
  toh: TohokuCatalogEntry,
  expected: number,
  review: GlossaryInstanceReview,
): Promise<CallToolResult> {
  const stored = await storeGlossaryInstanceReview({
    client,
    toh,
    expected,
    document: review as unknown as Record<string, unknown>,
  });
  if ('conflict' in stored) {
    return reviewFailure(
      'conflict',
      `The review of ${toh} is at revision ${stored.revision}, not ${expected}; nothing was saved. Read it again and reapply the change.`,
      { revision: stored.revision },
    );
  }
  if ('error' in stored) return reviewFailure('error', stored.error);
  return jsonResult({ ok: true, toh, revision: stored.revision });
}
