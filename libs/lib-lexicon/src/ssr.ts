export { readStarDict } from './lib/stardict';
export type { StarDict, StarDictEntry, StarDictKey } from './lib/stardict';
export { loadDictionary, projectHost } from './lib/load';
export type { LoadOutcome } from './lib/load';
export { selectDictionaries } from './lib/manifest';
export type { Dictionary } from './lib/manifest';
export { buildRows } from './lib/rows';
export type { DictionaryRows } from './lib/rows';
export { cutEntry } from './lib/cut-entry';
export { DictionaryRequestError } from './lib/api';
export {
  getDictionaryEntry,
  listDictionaries,
  searchDictionaries,
} from './lib/lookup';
export type {
  DictionaryEntry,
  DictionarySearch,
  DictionarySearchResults,
  DictionarySource,
  EntryEquivalent,
  EntryMatch,
} from './lib/lookup';
export type { MatchedIn, MatchMode } from './lib/matches';
export type { LexiconLanguage } from './lib/query-forms';
export {
  readDictionaryForms,
  readLexiconSources,
  readWholeEntries,
} from './lib/bulk-read';
export type { LexiconSource, WholeEntry } from './lib/bulk-read';
export { matchName, matchText } from './lib/match-terms';
export { TERM_MATCHES, TermIndex } from './lib/term-index';
export type { DictionaryForm, TermMatch } from './lib/term-index';
