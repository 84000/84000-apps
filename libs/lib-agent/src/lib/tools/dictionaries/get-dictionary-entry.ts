import { z } from 'zod';
import type { McpToolDefinition } from '../../types';
import { errorResult, jsonResult } from '../read/util';
import { toOutput } from './output';
import type { DictionarySource } from './source';

const inputSchema = {
  id: z.string().describe('The `id` of a `search-dictionaries` result'),
};

export function createGetDictionaryEntryTool(
  source: DictionarySource,
): McpToolDefinition {
  return {
    name: 'get-dictionary-entry',
    description:
      'Reads one entry of a third-party dictionary whole, with its full definition and every equivalent. Use it when `search-dictionaries` cut an entry short. Not 84000 content: name the dictionary when you rely on it. Requires editor.read.',
    inputSchema,
    annotations: {
      title: 'Get Dictionary Entry',
      readOnlyHint: true,
      openWorldHint: false,
    },
    handler: async ({ id }) => {
      const { data, error } = await source.entry(id);
      if (error !== null) return errorResult(error);
      return data
        ? jsonResult(toOutput(data))
        : errorResult(
            'There is no such dictionary entry. Take ids from `search-dictionaries` results.',
          );
    },
  };
}
