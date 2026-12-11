import { z } from 'zod';
import {
  CONTENT_SOURCES,
  hasPermission,
  resolveCommentWorks,
  type CommentWorkRef,
  type DataClient,
} from '@eightyfourthousand/data-access';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types';
import { errorResult } from '../read/util';

/** Shared guidance on converting a pending link into a passage mention. */
export const CONVERT_PENDING_LINK_GUIDANCE =
  'To convert a pending link into a passage mention: ' +
  '(1) dry-run `apply-work-edits` (`dryRun: true`) on the host work with `add-annotation` (`kind: "mention"`, `passageUuid`, `start`, `end`, `text` from the anchor, and `data: { entity, linkType, linkToh? }` from the mention — using the folio or passage entity when present, else the work) and `remove-annotation` (`passageUuid` and `annotationUuid` from the anchor); ' +
  '(2) dry-run `resolve-comment` (`dryRun: true`) with the thread `uuid`; ' +
  '(3) show the editor the dry-run results before applying `apply-work-edits` and then `resolve-comment` in that order.';

export const commentSourceSchema = z
  .enum(CONTENT_SOURCES)
  .optional()
  .describe(
    'Comments are draft-only ("draft", the default). Passing "published" returns no comments.',
  );

export const canReadComments = async (
  client: DataClient,
  source?: string,
): Promise<boolean> => {
  if (source === 'published') return false;
  return hasPermission({ client, permission: 'editor.read' });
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
