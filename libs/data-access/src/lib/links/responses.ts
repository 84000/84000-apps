import type { InvalidLinksReport } from './invalid-links';

/** What the invalid-links route returns. */
export type InvalidLinksResponse = InvalidLinksReport & { checkedAt: string };

/** What the target-published route returns: counts keyed by work uuid. */
export type TargetPublishedResponse = { counts: Record<string, number> };
