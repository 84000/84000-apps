import type { McpToolDefinition } from '../../types';
import { createGetDictionaryEntryTool } from './get-dictionary-entry';
import { createListDictionariesTool } from './list-dictionaries';
import { createSearchDictionariesTool } from './search-dictionaries';
import type { DictionarySource } from './source';

export const DICTIONARY_TOOL_NAMES = [
  'list-dictionaries',
  'search-dictionaries',
  'get-dictionary-entry',
] as const;

/** Tools that look words up in third-party dictionaries. */
export function createDictionaryTools(
  source: DictionarySource,
): McpToolDefinition[] {
  return [
    createListDictionariesTool(source),
    createSearchDictionariesTool(source),
    createGetDictionaryEntryTool(source),
  ];
}

export type {
  DictionaryAnswer,
  DictionaryEntry,
  DictionaryLanguage,
  DictionaryListing,
  DictionarySearch,
  DictionarySearchResponse,
  DictionarySource,
} from './source';
