import { z } from 'zod';
import {
  CONTENT_SOURCES,
  checkPermission,
  resolveCommentWorks,
  type CommentWorkRef,
  type DataClient,
} from '@eightyfourthousand/data-access';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types';
import { errorResult } from '../read/util';

/** Shared guidance on converting a pending link into a passage mention. */
export const CONVERT_PENDING_LINK_GUIDANCE =
  'Thread tags include replies. rootTags and mentions belong to the root. Replies have their own tags and mentions. ' +
  'To convert a pending link, use matchedCommentUuids from the list and `get-comment` to choose the matching root or reply and target. Stop if the anchor or mention.annotationData is missing or ambiguous, including folios with multiple catalogue placements. ' +
  'Dry-run `apply-work-edits` (dryRun: true) on the host work with three ops: ' +
  '`delete-text` (passageUuid, start, end, text from the anchor), ' +
  '`remove-annotation` (passageUuid, annotationUuid), and ' +
  '`add-annotation` (kind: "mention", passageUuid, start, omit `end`, copy mention.annotationData into data and set data.text to the anchored wording). ' +
  'Dry-run `resolve-comment` with the root uuid. Show the editor both results before applying `apply-work-edits`, then `resolve-comment` only after the edit succeeds.';

export const commentSourceSchema = z
  .enum(CONTENT_SOURCES)
  .optional()
  .describe(
    'Comments are draft-only ("draft", the default). Passing "published" returns no comments.',
  );

export type CommentReadAccess = 'allowed' | 'empty' | 'error';

export const checkCommentReadAccess = async (
  client: DataClient,
  source?: string,
): Promise<CommentReadAccess> => {
  if (source === 'published') return 'empty';
  const allowed = await checkPermission({ client, permission: 'editor.read' });
  if (allowed === null) return 'error';
  return allowed ? 'allowed' : 'empty';
};

export const resolveSingleOrAliasedWork = async (
  client: DataClient,
  workUuid?: string,
  toh?: string,
): Promise<
  { ok: true; works: CommentWorkRef[] } | { ok: false; result: CallToolResult }
> => {
  if (!workUuid && !toh) {
    return {
      ok: false,
      result: errorResult('Provide either workUuid or toh.'),
    };
  }
  if (workUuid && toh) {
    return {
      ok: false,
      result: errorResult('Provide only one of workUuid or toh, not both.'),
    };
  }

  const resolved = await resolveCommentWorks({ client, workUuid, toh });
  if (resolved.status === 'error') {
    return { ok: false, result: errorResult(resolved.error) };
  }
  if (resolved.status === 'not-found') {
    return {
      ok: false,
      result: errorResult(
        `No translation found for ${workUuid ? `UUID: ${workUuid}` : `toh: ${toh}`}`,
      ),
    };
  }
  return { ok: true, works: resolved.works };
};
