'use client';

import { useEffect, useState } from 'react';
import {
  createBrowserClient,
  getReusableNames,
  type ReusableName,
} from '@eightyfourthousand/data-access';

/** The names an added name may reuse: being read, failed, or read. */
export type ReusableNames =
  | { status: 'reading' }
  | { status: 'error' }
  | { status: 'read'; names: ReusableName[] };

/**
 * The names of an authority in one language that a new name may reuse,
 * read while `enabled`.
 */
export const useReusableNames = (
  authorityUuid: string,
  language: string | null,
  enabled: boolean,
): ReusableNames => {
  const key = enabled && language ? `${authorityUuid}:${language}` : null;
  const [read, setRead] = useState<{
    key: string;
    names: ReusableName[] | null;
  } | null>(null);

  useEffect(() => {
    if (!key || !language) return;
    let live = true;
    getReusableNames({
      client: createBrowserClient(),
      authorityUuid,
      language,
    }).then((names) => {
      if (live) setRead({ key, names });
    });
    return () => {
      live = false;
    };
  }, [key, authorityUuid, language]);

  if (!key || read?.key !== key) return { status: 'reading' };
  return read.names
    ? { status: 'read', names: read.names }
    : { status: 'error' };
};
