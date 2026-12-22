import { DataClient } from '../types';
import {
  DEFAULT_CONTENT_SOURCE,
  rpcFor,
  type ContentSource,
} from '../content-source';
import {
  GlossaryTermIndexRow,
  GlossaryTermNode,
  rowToGlossaryTermNode,
} from './pagination';

const DEFAULT_SEARCH_LIMIT = 20;
const MAX_SEARCH_LIMIT = 50;

const SEARCH_COLUMNS = `glossary_uuid,
   authority_uuid,
   term_number,
   definition,
   english,
   wylie,
   tibetan,
   sanskrit_plain,
   sanskrit_attested,
   chinese,
   pali,
   alternatives`;

/** `input` as a literal ILIKE pattern: its wildcards and escapes escaped. */
export const escapeIlike = (input: string) =>
  input.replace(/\\/g, '\\\\').replace(/%/g, '\\%').replace(/_/g, '\\_');

export const searchWorkGlossaryTerms = async ({
  client,
  workUuid,
  query,
  limit = DEFAULT_SEARCH_LIMIT,
  withAttestations = false,
  withReconstructed,
  source = DEFAULT_CONTENT_SOURCE,
}: {
  client: DataClient;
  workUuid: string;
  query: string;
  limit?: number;
  withAttestations?: boolean;
  withReconstructed?: boolean;
  source?: ContentSource;
}): Promise<GlossaryTermNode[]> => {
  const trimmed = query.trim();
  if (!trimmed) {
    return [];
  }

  const clampedLimit = Math.min(Math.max(limit, 1), MAX_SEARCH_LIMIT);
  const pattern = `${escapeIlike(trimmed)}%`;

  const { data, error } = await client
    .rpc(rpcFor('workGlossarySearch', source), {
      p_work_uuid: workUuid,
      p_pattern: pattern,
      p_limit: clampedLimit,
    })
    .select(SEARCH_COLUMNS);

  if (error) {
    console.error(`Failed to search glossary terms: ${error.message}`);
    return [];
  }

  const rows = (data ?? []) as GlossaryTermIndexRow[];
  return rows.map((row) =>
    rowToGlossaryTermNode({ ...row, withAttestations, withReconstructed }),
  );
};
