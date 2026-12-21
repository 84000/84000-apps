import { NextRequest, NextResponse } from 'next/server';
import { checkPermission } from '../auth';
import { createServerClient } from '../client-ssr';
import type { DataClient } from '../types';
import { getInvalidLinks } from './invalid-links';
import {
  countPendingLinksByWork,
  getPendingLinksToPublished,
} from './pending-published';
import type {
  InvalidLinksResponse,
  TargetPublishedResponse,
} from './responses';

/** How long a library-wide invalid-link check is served before it reruns. */
export const INVALID_LINKS_TTL_MS = 60 * 60 * 1000;

const NO_STORE = { 'Cache-Control': 'no-store' };

const failure = (status: number, error: string) =>
  NextResponse.json({ error }, { status, headers: NO_STORE });

/** The caller's client when they may read the editor's data, else a response. */
const editorClient = async (): Promise<DataClient | NextResponse> => {
  const client = await createServerClient();
  const {
    data: { user },
  } = await client.auth.getUser();
  if (!user) return failure(401, 'Sign in to read links.');

  const allowed = await checkPermission({ client, permission: 'editor.read' });
  if (allowed === null) return failure(500, 'Could not check permissions.');
  if (!allowed) return failure(403, 'Reading links needs editor access.');
  return client;
};

/** Live per-work counts of pending links whose target is published. */
export const handleTargetPublishedGet = async () => {
  const client = await editorClient();
  if (client instanceof NextResponse) return client;

  const links = await getPendingLinksToPublished({ client });
  if (!links) return failure(500, 'Could not read pending links.');

  const body: TargetPublishedResponse = {
    counts: Object.fromEntries(countPendingLinksByWork(links)),
  };
  return NextResponse.json(body, { headers: NO_STORE });
};

let cached: { response: InvalidLinksResponse; at: number } | null = null;
let running: Promise<InvalidLinksResponse | null> | null = null;

/** One check at a time; callers that arrive meanwhile share its result. */
const runCheck = (client: DataClient) => {
  running ??= (async () => {
    try {
      const report = await getInvalidLinks({ client });
      if (!report) return null;
      const at = Date.now();
      const response = { ...report, checkedAt: new Date(at).toISOString() };
      cached = { response, at };
      return response;
    } finally {
      running = null;
    }
  })();
  return running;
};

/**
 * The library-wide invalid links, kept in server memory for about an hour.
 * `?refresh=1` runs the check again. The result is the same for every editor,
 * so it is shared between them; each request still checks the caller's access.
 */
export const handleInvalidLinksGet = async (request: NextRequest) => {
  const client = await editorClient();
  if (client instanceof NextResponse) return client;

  const refresh = request.nextUrl.searchParams.get('refresh') === '1';
  const fresh = cached && Date.now() - cached.at < INVALID_LINKS_TTL_MS;
  const response =
    !refresh && fresh ? cached?.response : await runCheck(client);
  if (!response) return failure(500, 'Could not check links.');

  return NextResponse.json(response, { headers: NO_STORE });
};
