import { z } from 'zod';
import type {
  DataClient,
  TohokuCatalogEntry,
} from '@eightyfourthousand/data-access';
import {
  getWorkFoliosAt,
  getWorkUuidByToh,
} from '@eightyfourthousand/data-access';
import type { McpToolDefinition } from '../../types';
import { jsonResult } from '../read/util';
import {
  type FolioReferenceInput,
  folioReferenceSchema,
} from './comparison-set';
import {
  COMPARISON_MAX_FOLIOS,
  COMPARISON_RESOURCE_URI,
  COMPARISON_TOOL_NAMES,
} from './shared';

/**
 * Hosts that honour MCP Apps visibility hide this tool from the model, so the
 * Tibetan it returns stays out of the conversation. Not access control: reads
 * run with the caller's client.
 */
const APP_ONLY_META = Object.freeze({
  ui: Object.freeze({
    resourceUri: COMPARISON_RESOURCE_URI,
    visibility: Object.freeze(['app'] as const),
  }),
});

const inputSchema = {
  refs: z.array(folioReferenceSchema).min(1).max(COMPARISON_MAX_FOLIOS),
};

/** One reference's Tibetan, or that the studio holds no such folio side. */
type ComparisonFolio = { found: true; tibetan: string } | { found: false };

const refKey = ({ toh, volume, folio, side }: FolioReferenceInput) =>
  `${toh}|${volume ?? ''}|${folio}|${side}`;

async function readFolio(
  client: DataClient,
  ref: FolioReferenceInput,
  workUuid: string | null,
): Promise<ComparisonFolio> {
  if (!workUuid) return { found: false };
  const at = await getWorkFoliosAt({
    client,
    uuid: workUuid,
    toh: ref.toh as TohokuCatalogEntry,
    folioNumber: ref.folio,
    side: ref.side,
    volume: ref.volume ?? undefined,
  });
  const [folio] = at?.folios ?? [];
  return folio ? { found: true, tibetan: folio.content } : { found: false };
}

/**
 * App-only tool the comparison view calls to load the Tibetan of its Degé folio
 * references. Returns `{ folios }`, one entry per ref in order; a ref the
 * studio cannot resolve is `{ found: false }`. Reads only.
 */
export function createReadComparisonFoliosTool(
  client: DataClient,
): McpToolDefinition {
  return {
    name: COMPARISON_TOOL_NAMES.readFolios,
    description:
      'Called only by the comparison view to load the Tibetan of Degé folio sides; do not call it from chat. Use get-translation-folios instead.',
    inputSchema,
    annotations: {
      title: 'Read Comparison Folios',
      readOnlyHint: true,
      idempotentHint: true,
      openWorldHint: false,
    },
    _meta: APP_ONLY_META,
    handler: async ({ refs }) => {
      const works = new Map<string, Promise<string | null>>();
      const workOf = (toh: string) => {
        if (!works.has(toh)) works.set(toh, getWorkUuidByToh({ client, toh }));
        return works.get(toh) as Promise<string | null>;
      };
      const reads = new Map<string, Promise<ComparisonFolio>>();
      const folios = await Promise.all(
        refs.map((ref: FolioReferenceInput) => {
          const key = refKey(ref);
          if (!reads.has(key)) {
            reads.set(
              key,
              workOf(ref.toh)
                .then((uuid) => readFolio(client, ref, uuid))
                .catch((error) => {
                  console.error('Error reading comparison folio:', error);
                  return { found: false } as const;
                }),
            );
          }
          return reads.get(key) as Promise<ComparisonFolio>;
        }),
      );
      return jsonResult({ folios });
    },
  };
}
