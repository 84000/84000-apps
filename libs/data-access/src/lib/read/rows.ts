/**
 * Draft and published rows in the shapes the publish pipeline serializes: the published
 * table shapes, which the draft readers return too.
 */

export interface PublishedPassage {
  uuid: string;
  work_uuid: string;
  content: string | null;
  label: string | null;
  sort: number | null;
  parent: string | null;
  type: string | null;
  toh: string | null;
}

export interface PublishedAnnotation {
  uuid: string;
  passage_uuid: string;
  work_uuid: string;
  type: string;
  start: number;
  end: number;
  content: unknown;
  toh: string | null;
}

export interface PublishedGlossaryTerm {
  glossary_uuid: string;
  authority_uuid: string;
  work_uuid: string;
  headword: string | null;
  headword_language: string | null;
  english: string | null;
  wylie: string | null;
  tibetan: string | null;
  sanskrit_plain: string | null;
  sanskrit_attested: string | null;
  chinese: string | null;
  pali: string | null;
  alternatives: string | null;
  definition: string | null;
  english_sort: string | null;
  headword_sort: string | null;
  term_number: number | null;
  search_text: string | null;
}
