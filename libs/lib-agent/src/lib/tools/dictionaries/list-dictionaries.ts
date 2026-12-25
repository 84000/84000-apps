import type { McpToolDefinition } from '../../types';
import { errorResult, jsonResult } from '../read/util';
import { withCitation } from './output';
import type { DictionarySource } from './source';

export function createListDictionariesTool(
  source: DictionarySource,
): McpToolDefinition {
  return {
    name: 'list-dictionaries',
    description:
      'Lists the third-party Tibetan and Sanskrit dictionaries that `search-dictionaries` looks words up in: each one\'s slug, title, citation, languages and number of entries. They are reference works by other authors, not 84000 content. `machineGenerated` marks a dictionary that no editor compiled or checked, so weigh its entries accordingly. `wordSearch` marks one whose English definitions `search-dictionaries` can search with `match: "words"`. Requires editor.read.',
    inputSchema: {},
    annotations: {
      title: 'List Dictionaries',
      readOnlyHint: true,
      openWorldHint: false,
    },
    handler: async () => {
      const { data, error } = await source.list();
      return data
        ? jsonResult({ dictionaries: data.map(withCitation) })
        : errorResult(error);
    },
  };
}
