import type { SupabaseClient } from '@supabase/supabase-js';

/** A request that can't be answered as it stands, with a message for the caller. */
export class DictionaryRequestError extends Error {}

type ApiError = { message: string; details?: string | null } | null;

/** Throws a failed request's error, with the reason for a network failure. */
export const throwIf = (error: ApiError) => {
  if (!error) return;
  // A network failure says only "fetch failed" and keeps the reason in here.
  const cause = /^Caused by: (.+)$/m.exec(error.details ?? '')?.[1];
  throw new Error(cause ? `${error.message} (${cause})` : error.message);
};

/** A request's data. Throws when it fails. */
export const succeed = async <T>(
  request: PromiseLike<{ data: T | null; error: ApiError }>,
) => {
  const { data, error } = await request;
  throwIf(error);
  return data;
};

/** The client's `lexicon` schema. */
export const lexicon = (client: SupabaseClient) => client.schema('lexicon');
