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
      "The query's language. Default: Tibetan script is read as `bo`, Devanagari as `sa`, and Latin letters as all three. `sa` also finds the Tibetan entries that give the word as an equivalent; `en` finds only marked English equivalents. With `words`, leave it out or give `en`",
    ),
  match: z
    .enum(['exact', 'prefix', 'words'])
    .nullish()
    .describe(
      '`exact` (default): the whole headword, lookup key or equivalent, and its spelling variants. `prefix`: any of those that starts with the query. `words`: entries whose English definition holds every word of the query',
    ),
  dictionaries: z
    .array(z.string())
    .nullish()
    .describe(
      'Slugs from `list-dictionaries`. Default: every dictionary, or with `words` every one marked `wordSearch`',
    ),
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
      "Looks words up in third-party Tibetan and Sanskrit dictionaries. These are reference works by other authors, not 84000 content: for 84000's own terminology use the glossary tools, and name the dictionary (`dictionary`) when you rely on an entry. Choose `match` by what you have. With a Tibetan or Sanskrit word, use `exact`, or `prefix` for the compounds that begin with it. With English, use `words` to find the Tibetan or Sanskrit terms defined by it: every word counts, common ones included, in any order, and only regular endings are ignored (`mind` finds `minds`, not `mental`; `man` misses `men`), so start with one or two telling words and try synonyms. `exact` finds English only where a dictionary marks an equivalent, which few do. Each result says what matched (`match`): the headword, another lookup key, an equivalent the entry gives, or its definition, with the text around the first matched word; `spellingVariant` is true when the dictionary spells it another way, such as `gyo` for `g.yo` or a Sanskrit word with its case ending. `total` counts every match, by dictionary in `dictionaries`; when `truncated`, search one dictionary at a time, name the `language` or, with `words`, add a word, and raise `limit` only if entries are short. A search returns at most 100 entries, so when a search has more than that in one dictionary the rest can't be reached. Long definitions and lists of equivalents are cut, as `definitionTruncated` and `equivalentsTruncated` say: read the whole entry with `get-dictionary-entry`. Requires editor.read.",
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
