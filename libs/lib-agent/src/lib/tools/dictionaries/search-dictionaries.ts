import { z } from 'zod';
import type { McpToolDefinition } from '../../types';
import { errorResult, jsonResult } from '../read/util';
import { toOutput } from './output';
import type { DictionarySource } from './source';

const inputSchema = {
  query: z
    .string()
    .describe(
      'The word or phrase: Tibetan in Unicode or Wylie, Sanskrit in IAST or Devanagari, or English',
    ),
  language: z
    .enum(['bo', 'sa', 'en'])
    .nullish()
    .describe(
      "The query's language. Default: Tibetan script is read as `bo`, Devanagari as `sa`, and Latin letters as all three. `sa` also finds the Tibetan entries that give the word as an equivalent; `en` finds only entries with a marked English equivalent, not words in a definition",
    ),
  match: z
    .enum(['exact', 'prefix'])
    .nullish()
    .describe(
      '`exact` (default): the whole word, and its spelling variants. `prefix`: everything that starts with the query',
    ),
  dictionaries: z
    .array(z.string())
    .nullish()
    .describe('Slugs from `list-dictionaries`. Default: every dictionary'),
  limit: z
    .number()
    .int()
    .min(1)
    .max(100)
    .nullish()
    .describe('How many entries to return, 1 to 100. Default 20'),
};

export function createSearchDictionariesTool(
  source: DictionarySource,
): McpToolDefinition {
  return {
    name: 'search-dictionaries',
    description:
      "Looks a word up in third-party Tibetan and Sanskrit dictionaries. These are reference works by other authors, not 84000 content: for 84000's own terminology use the glossary tools, and name the dictionary (`dictionary`) when you rely on an entry. Each result says what matched (`match`): the headword, another lookup key, or an equivalent the entry gives; `spellingVariant` is true when the dictionary spells it another way, such as `gyo` for `g.yo` or a Sanskrit word with its case ending. Few dictionaries mark English equivalents, so finding nothing for an English word doesn't mean they lack it: search the Tibetan or Sanskrit. `total` counts every match, by dictionary in `dictionaries`; when `truncated`, search one dictionary at a time or name the `language`, and raise `limit` only if entries are short. A search returns at most 100 entries, so when one word has more than that in one dictionary, as a few common Sanskrit words do, the rest can't be reached. Long definitions and lists of equivalents are cut, as `definitionTruncated` and `equivalentsTruncated` say: read the whole entry with `get-dictionary-entry`. Requires editor.read.",
    inputSchema,
    annotations: {
      title: 'Search Dictionaries',
      readOnlyHint: true,
      openWorldHint: false,
    },
    handler: async ({ query, language, match, dictionaries, limit }) => {
      const { data, error } = await source.search({
        query,
        language,
        match,
        dictionaries,
        limit,
      });
      return data
        ? jsonResult({ ...data, results: data.results.map(toOutput) })
        : errorResult(error);
    },
  };
}
