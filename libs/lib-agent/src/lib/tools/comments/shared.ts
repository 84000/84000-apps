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
  'Thread tags include replies. rootTags and mentions belong to the root. Each reply has its own tags and mentions. On lists, use matchedCommentUuids to choose the matching comment and its mention. ' +
  'To convert a pending link into a passage mention: ' +
  '(1) dry-run `apply-work-edits` (`dryRun: true`) on the host work with three ops for the anchored span: ' +
  '`delete-text` (`passageUuid`, `start`, `end`, `text` from the anchor — removes the plain text and guards against stale offsets), ' +
  '`remove-annotation` (`passageUuid` and `annotationUuid` from each anchor), and ' +
  '`add-annotation` (`kind: "mention"`, `passageUuid`, `start` — omit `end`, because mentions are zero-length inline nodes — with `data: { entity, linkType, text?, linkToh?, isSameWork? }` where `entity` and `linkType` come from the mention, `data.linkToh` comes from `mention.toh` when present, `data.text` preserves the anchored wording when needed, and `data.isSameWork: true` when `mention.workUuid` equals the host work); ' +
  '(2) dry-run `resolve-comment` (`dryRun: true`) with the thread `uuid`; ' +
  '(3) show the editor both dry-run results before applying `apply-work-edits` and then `resolve-comment` in that order.';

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
