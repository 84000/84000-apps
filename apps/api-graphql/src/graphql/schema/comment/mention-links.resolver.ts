import {
  countPendingLinksByWork,
  getInvalidLinks,
  getPendingLinksToPublished,
  type DataClient,
  type InvalidLinksReport,
} from '@eightyfourthousand/data-access';
import {
  requireEditorReadPermission,
  type GraphQLContext,
} from '../../context';

/** How long a library-wide invalid-link check is served before it reruns. */
export const INVALID_LINKS_TTL_MS = 60 * 60 * 1000;

type CheckedReport = InvalidLinksReport & { checkedAt: string };

/** Throws unless the caller is signed in and holds editor.read. */
const requireEditorRead = async (ctx: GraphQLContext) => {
  const access = await requireEditorReadPermission(ctx);
  if (!access.ok) throw new Error(access.error);
};

/**
 * Query resolver for `targetPublishedCounts`. Read live with the caller's
 * client.
 */
export const targetPublishedCountsQueryResolver = async (
  _parent: unknown,
  _args: unknown,
  ctx: GraphQLContext,
) => {
  await requireEditorRead(ctx);
  if (ctx.source === 'published') return [];

  const links = await getPendingLinksToPublished({ client: ctx.supabase });
  if (!links) throw new Error('Could not read pending links.');

  return [...countPendingLinksByWork(links)].map(([workUuid, count]) => ({
    workUuid,
    count,
  }));
};

let cached: { report: CheckedReport; at: number } | null = null;
let running: Promise<CheckedReport | null> | null = null;

/**
 * One check at a time; callers that arrive meanwhile, a refresh included,
 * share its result.
 */
const runCheck = (client: DataClient) => {
  running ??= (async () => {
    try {
      const found = await getInvalidLinks({ client });
      if (!found) return null;
      const at = Date.now();
      const report = { ...found, checkedAt: new Date(at).toISOString() };
      cached = { report, at };
      return report;
    } finally {
      running = null;
    }
  })();
  return running;
};

/**
 * Query resolver for `invalidLinks`. The check is the same for every editor,
 * so it is kept in server memory and shared between them; every request still
 * checks the caller's access first.
 */
export const invalidLinksQueryResolver = async (
  _parent: unknown,
  args: { refresh?: boolean | null },
  ctx: GraphQLContext,
): Promise<CheckedReport> => {
  await requireEditorRead(ctx);
  if (ctx.source === 'published') {
    return { links: [], checked: 0, checkedAt: new Date().toISOString() };
  }

  const fresh = cached && Date.now() - cached.at < INVALID_LINKS_TTL_MS;
  const report =
    !args.refresh && fresh ? cached?.report : await runCheck(ctx.supabase);
  if (!report) throw new Error('Could not check links.');
  return report;
};
