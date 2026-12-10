import {
  alignmentMatchFromDTO,
  glossaryMatchFromDTO,
  searchResultsFromDTO,
} from './search';

describe('glossaryMatchFromDTO', () => {
  it('uses glossary UUID as the searchable result identity', () => {
    const result = glossaryMatchFromDTO({
      authority_uuid: 'authority-uuid',
      glossary_uuid: 'glossary-uuid',
      content: 'Buddha',
      entry: {
        uuid: 'glossary-uuid',
        authority_uuid: 'authority-uuid',
        work_uuid: 'work-uuid',
        definition: 'Definition',
        names: {},
      },
    });

    expect(result.uuid).toBe('glossary-uuid');
    expect(result.entry.authority).toBe('authority-uuid');
    // The published search does not say where an entry matched.
    expect(result.matches).toEqual([]);
  });

  it('maps where the entry matched', () => {
    const result = glossaryMatchFromDTO({
      authority_uuid: 'authority-uuid',
      glossary_uuid: 'glossary-uuid',
      content: 'bodhisattva',
      entry: {
        uuid: 'glossary-uuid',
        authority_uuid: 'authority-uuid',
        work_uuid: 'work-uuid',
        names: {},
      },
      matches: [
        {
          field: 'name',
          glossary_uuid: 'wylie-uuid',
          language: 'Bo-Ltn',
          content: 'byang chub sems dpa’',
          tibetan: 'བྱང་ཆུབ་སེམས་དཔའ།',
        },
        { field: 'definition', glossary_uuid: 'glossary-uuid' },
      ],
    });

    expect(result.matches).toEqual([
      {
        field: 'name',
        glossaryUuid: 'wylie-uuid',
        language: 'Bo-Ltn',
        termType: undefined,
        content: 'byang chub sems dpa’',
        tibetan: 'བྱང་ཆུབ་སེམས་དཔའ།',
      },
      { field: 'definition', glossaryUuid: 'glossary-uuid' },
    ]);
  });
});

describe('alignmentMatchFromDTO', () => {
  it('uses the passage UUID as the result identity', () => {
    const result = alignmentMatchFromDTO({
      passage_uuid: 'passage-uuid',
      english_label: '1.10',
      english: 'English',
      tibetan: 'Tibetan',
      tibetan_volume_number: '1',
      tibetan_folio_number: '2',
    });

    expect(result.uuid).toBe('passage-uuid');
    expect(result.label).toBe('1.10');
  });
});

describe('searchResultsFromDTO', () => {
  const dto = {
    passage_matches: [],
    alignment_matches: [],
    bibliography_matches: [],
    glossary_matches: [],
  };

  it('keeps the glossary total only when the search left entries out', () => {
    expect(
      searchResultsFromDTO({ ...dto, glossary_total: 600 }).glossaryTotal,
    ).toBe(600);
    expect(
      searchResultsFromDTO({ ...dto, glossary_total: 0 }).glossaryTotal,
    ).toBeUndefined();
    expect(searchResultsFromDTO(dto).glossaryTotal).toBeUndefined();
  });
});
