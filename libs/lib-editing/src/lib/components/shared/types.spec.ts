import {
  locationForPassageType,
  passageTypeName,
  sectionForPassageType,
  typeChoicesFor,
  typeChoicesIn,
} from './types';

describe('sectionForPassageType', () => {
  it.each([
    ['endnotesHeader', 'endnotes'],
    ['abbreviationsHeader', 'abbreviations'],
    ['introductionHeader', 'introduction'],
    ['translation ', 'translation'],
    ['translation', 'translation'],
    ['unknown', 'unknown'],
    [undefined, ''],
    [null, ''],
  ])('reads %p as section %p', (type, section) => {
    expect(sectionForPassageType(type)).toBe(section);
  });
});

describe('locationForPassageType', () => {
  it.each([
    ['endnotesHeader', 'right', 'endnotes'],
    ['abbreviationsHeader', 'right', 'abbreviations'],
    ['introductionHeader', 'main', 'front'],
    ['translation ', 'main', 'translation'],
    ['unknown', 'main', 'translation'],
    [undefined, 'main', 'translation'],
    [null, 'main', 'translation'],
  ])('places %p in %s/%s', (type, panel, tab) => {
    expect(locationForPassageType(type)).toEqual({ panel, tab });
  });
});

describe('typeChoicesIn', () => {
  it("lists a tab's body types, or its header types", () => {
    expect(typeChoicesIn('front')).toEqual([
      'acknowledgment',
      'introduction',
      'summary',
    ]);
    expect(typeChoicesIn('front', true)).toEqual([
      'acknowledgmentHeader',
      'introductionHeader',
      'summaryHeader',
    ]);
  });

  it('lists none outside Front and Translation', () => {
    for (const tab of ['endnotes', 'abbreviations', 'glossary', undefined]) {
      expect(typeChoicesIn(tab)).toEqual([]);
    }
  });
});

describe('typeChoicesFor', () => {
  it('reads a stored type with trailing whitespace', () => {
    expect(typeChoicesFor('summary ')).toEqual(typeChoicesFor('summary'));
    expect(typeChoicesFor('introductionHeader ')).toEqual(
      typeChoicesIn('front', true),
    );
  });

  it('offers the body types of the front tab', () => {
    expect(typeChoicesFor('summary')).toEqual([
      'acknowledgment',
      'introduction',
      'summary',
    ]);
  });

  it('offers the body types of the translation tab', () => {
    expect(typeChoicesFor('translation')).toEqual([
      'appendix',
      'colophon',
      'homage',
      'prelude',
      'prologue',
      'translation',
    ]);
  });

  it('offers only header types for a header', () => {
    expect(typeChoicesFor('introductionHeader')).toEqual([
      'acknowledgmentHeader',
      'introductionHeader',
      'summaryHeader',
    ]);
  });

  it.each([
    'endnotes',
    'endnotesHeader',
    'abbreviations',
    'abbreviationsHeader',
    'unknown',
    undefined,
  ])('offers nothing for %p', (type) => {
    expect(typeChoicesFor(type)).toEqual([]);
  });
});

describe('passageTypeName', () => {
  it.each([
    ['colophon', 'Colophon'],
    ['colophonHeader', 'Colophon header'],
    ['acknowledgment', 'Acknowledgment'],
  ])('names %p %p', (type, name) => {
    expect(passageTypeName(type)).toBe(name);
  });
});
