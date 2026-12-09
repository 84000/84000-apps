import {
  GlossaryTermInstance,
  GlossaryTermInstanceDTO,
  glossaryTermInstanceFromDTO,
} from '@eightyfourthousand/data-access';

export const RESULTS_ENTITIES = [
  'alignments',
  'passages',
  'bibliographies',
  'glossaries',
] as const;

export type ResultsEntity = (typeof RESULTS_ENTITIES)[number];

export const RESULTS_ENTITY_LABELS: Record<ResultsEntity, string> = {
  alignments: 'Translation Passages',
  passages: 'Other Passages',
  bibliographies: 'Bibliographies',
  glossaries: 'Glossaries',
} as const;

export type BibliographySearchMatchDTO = {
  bibliography_uuid: string;
  content: string;
};

/** Where a glossary entry matched: one of its names, or its definition. */
export type GlossaryMatchLocationDTO =
  | {
      field: 'name';
      /** The glossaries row holding the name. */
      glossary_uuid: string;
      language: string;
      term_type?: string;
      content: string;
      /** The name in Tibetan script, for a Wylie (`Bo-Ltn`) name. */
      tibetan?: string;
    }
  | {
      field: 'definition';
      /** The entry whose own definition matched. */
      glossary_uuid: string;
    };

export type GlossarySearchMatchDTO = {
  authority_uuid: string;
  glossary_uuid: string;
  content: string;
  entry: GlossaryTermInstanceDTO;
  /** Absent from the published search, which matches the main English name only. */
  matches?: GlossaryMatchLocationDTO[];
};

export type PassageSearchMatchDTO = {
  passage_uuid: string;
  type: ResultsEntity;
  label: string;
  content: string;
};

export type AlignmentSearchMatchDTO = {
  passage_uuid: string;
  english_label: string;
  english: string;
  tibetan: string;
  tibetan_volume_number: string;
  tibetan_folio_number: string;
};

export type SearchMatch = {
  type: string;
  uuid: string;
  content: string;
};

export type PassageMatch = SearchMatch & {
  type: 'passage';
  section: string;
  label: string;
};

export type AlignmentMatch = SearchMatch & {
  type: 'alignment';
  section: 'translation';
  label: string;
  source: string;
  volume: string;
  folio: string;
};

export type BibliographyMatch = SearchMatch & {
  type: 'bibliography';
};

export type GlossaryMatchLocation =
  | {
      field: 'name';
      glossaryUuid: string;
      language: string;
      termType?: string;
      content: string;
      tibetan?: string;
    }
  | {
      field: 'definition';
      glossaryUuid: string;
    };

export type GlossaryMatch = SearchMatch & {
  type: 'glossary';
  entry: GlossaryTermInstance;
  /** Where the entry matched, best first; empty when the search does not say. */
  matches: GlossaryMatchLocation[];
};

export type SearchResultsDTO = {
  passage_matches: PassageSearchMatchDTO[];
  alignment_matches: AlignmentSearchMatchDTO[];
  bibliography_matches: BibliographySearchMatchDTO[];
  glossary_matches: GlossarySearchMatchDTO[];
  /** Every matching entry; the draft search returns only the first few hundred. */
  glossary_total?: number;
};

export type SearchResult =
  | SearchMatch
  | PassageMatch
  | AlignmentMatch
  | BibliographyMatch
  | GlossaryMatch;

export type SearchResults = {
  passages: PassageMatch[];
  alignments: AlignmentMatch[];
  bibliographies: SearchMatch[];
  glossaries: SearchMatch[];
  /** How many glossary entries matched, when more than `glossaries` holds. */
  glossaryTotal?: number;
};

export const bibliographyMatchFromDTO = (
  dto: BibliographySearchMatchDTO,
): BibliographyMatch => {
  return {
    type: 'bibliography',
    uuid: dto.bibliography_uuid,
    content: dto.content,
  };
};

export const glossaryMatchLocationFromDTO = (
  dto: GlossaryMatchLocationDTO,
): GlossaryMatchLocation =>
  dto.field === 'definition'
    ? { field: 'definition', glossaryUuid: dto.glossary_uuid }
    : {
        field: 'name',
        glossaryUuid: dto.glossary_uuid,
        language: dto.language,
        termType: dto.term_type,
        content: dto.content,
        tibetan: dto.tibetan,
      };

export const glossaryMatchFromDTO = (
  dto: GlossarySearchMatchDTO,
): GlossaryMatch => {
  return {
    type: 'glossary',
    uuid: dto.glossary_uuid,
    content: dto.content,
    entry: glossaryTermInstanceFromDTO(dto.entry),
    matches: (dto.matches ?? []).map(glossaryMatchLocationFromDTO),
  };
};

export const passageMatchFromDTO = (
  dto: PassageSearchMatchDTO,
): PassageMatch => {
  return {
    type: 'passage',
    uuid: dto.passage_uuid,
    section: dto.type,
    label: dto.label,
    content: dto.content,
  };
};

export const alignmentMatchFromDTO = (
  dto: AlignmentSearchMatchDTO,
): AlignmentMatch => {
  return {
    type: 'alignment',
    section: 'translation',
    uuid: dto.passage_uuid,
    label: dto.english_label,
    content: dto.english,
    source: dto.tibetan,
    volume: dto.tibetan_volume_number,
    folio: dto.tibetan_folio_number,
  };
};

export const searchResultsFromDTO = (dto: SearchResultsDTO): SearchResults => {
  return {
    passages: dto.passage_matches.map(passageMatchFromDTO),
    alignments: dto.alignment_matches.map(alignmentMatchFromDTO),
    bibliographies: dto.bibliography_matches.map(bibliographyMatchFromDTO),
    glossaries: dto.glossary_matches.map(glossaryMatchFromDTO),
    ...(dto.glossary_total != null &&
    dto.glossary_total > dto.glossary_matches.length
      ? { glossaryTotal: dto.glossary_total }
      : {}),
  };
};
