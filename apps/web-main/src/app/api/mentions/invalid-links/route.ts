import { handleInvalidLinksGet } from '@eightyfourthousand/data-access/ssr';

export const dynamic = 'force-dynamic';

// The library-wide check reads every link; on production data it takes tens
// of seconds when the cache is cold.
export const maxDuration = 120;

export const GET = handleInvalidLinksGet;
