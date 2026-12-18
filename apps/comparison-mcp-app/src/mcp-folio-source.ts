import type {
  FolioLookup,
  FolioSource,
} from '@eightyfourthousand/lib-editing/comparison';
import { COMPARISON_TOOL_NAMES } from './tool-names';
import { isRecord, readToolResult, type ToolCaller } from './tool-result';

const toLookup = (value: unknown): FolioLookup =>
  isRecord(value) && value.found === true && typeof value.tibetan === 'string'
    ? { found: true, tibetan: value.tibetan }
    : { found: false };

/**
 * Loads folio Tibetan with the app-only `read-comparison-folios` tool, so the
 * text never passes through the conversation. Rejects when the call fails.
 */
export function createMcpFolioSource(caller: ToolCaller): FolioSource {
  return {
    async loadFolios(refs) {
      const result = readToolResult(
        await caller.callServerTool({
          name: COMPARISON_TOOL_NAMES.readFolios,
          arguments: { refs },
        }),
      );
      const folios = result?.body?.folios;
      if (!result || result.isError || !Array.isArray(folios)) {
        throw new Error(result?.text || 'The folios could not be read.');
      }
      return refs.map((_, index) => toLookup(folios[index]));
    },
  };
}
