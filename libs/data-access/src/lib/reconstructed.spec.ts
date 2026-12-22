import {
  markReconstructedNames,
  markReconstructedTitle,
  reconstructedNamesIn,
} from './reconstructed';
import type { Title } from './types/title';

describe('reconstructedNamesIn', () => {
  it('lists the names labelled reconstructed, without label or asterisk', () => {
    expect(
      reconstructedNamesIn(
        '*bala (Reconstructed Semantic), abala (Reconstructed Phonetic), balā (Attested Source), sabala',
      ),
    ).toEqual(['bala', 'abala']);
  });

  it('drops both asterisks of a name stored with its own', () => {
    expect(
      reconstructedNamesIn('**muktikājñāptikarman (Reconstructed Semantic)'),
    ).toEqual(['muktikājñāptikarman']);
  });

  it('lists a name once when both reconstructions label it', () => {
    expect(
      reconstructedNamesIn(
        '*abala (Reconstructed Semantic), abala (Reconstructed Phonetic)',
      ),
    ).toEqual(['abala']);
  });

  it('is empty without a list', () => {
    expect(reconstructedNamesIn(null)).toEqual([]);
    expect(reconstructedNamesIn('abala (Source Unspecified)')).toEqual([]);
  });
});

describe('markReconstructedNames', () => {
  it.each([
    ['abala, abalā', ['abala'], '*abala, abalā'],
    ['bala, abala', ['bala'], '*bala, abala'],
    ['abala, bala', ['bala'], 'abala, *bala'],
    ['sabala, bala, balā', ['bala'], 'sabala, *bala, balā'],
  ])('marks only the listed name in %s', (sanskrit, names, marked) => {
    expect(markReconstructedNames(sanskrit, names)).toBe(marked);
  });

  it('goes by the labels of a labelled list', () => {
    expect(
      markReconstructedNames(
        'abala (Reconstructed Phonetic), abalā (Attested Source), bala',
      ),
    ).toBe('*abala (Reconstructed Phonetic), abalā (Attested Source), bala');
  });

  it('shows one asterisk on a name that already has one or two', () => {
    expect(
      markReconstructedNames(
        '*bala (Reconstructed Semantic), **muktikā (Reconstructed Semantic)',
        ['bala', 'muktikā'],
      ),
    ).toBe('*bala (Reconstructed Semantic), *muktikā (Reconstructed Semantic)');
    expect(markReconstructedNames('*muktikā', ['muktikā'])).toBe('*muktikā');
  });

  it('leaves a list with nothing reconstructed as it is', () => {
    const list = '*gandharāja, abala (Source Unspecified)';
    expect(markReconstructedNames(list, [])).toBe(list);
    expect(markReconstructedNames(list, null)).toBe(list);
  });
});

describe('markReconstructedTitle', () => {
  const title = (overrides: Partial<Title>): Title => ({
    uuid: 'title-1',
    title: 'Devi',
    language: 'Sa-Ltn',
    type: 'mainTitle',
    attestation: 'reconstructedSemantic',
    ...overrides,
  });

  it('marks a reconstructed Sanskrit title', () => {
    expect(markReconstructedTitle('Devi', [title({})])).toBe('*Devi');
  });

  it('marks it when every match is reconstructed', () => {
    expect(
      markReconstructedTitle('Devi', [
        title({}),
        title({ uuid: 'title-2', attestation: 'reconstructedPhonetic' }),
      ]),
    ).toBe('*Devi');
  });

  it('goes by the title-page titles, not an other title worded the same', () => {
    const other = title({ type: 'otherTitle', attestation: undefined });

    expect(markReconstructedTitle('Devi', [title({}), other])).toBe('*Devi');
    expect(markReconstructedTitle('Devi', [other])).toBe('Devi');
  });

  it('leaves it when no Sanskrit title has that wording', () => {
    expect(
      markReconstructedTitle('Devi', [
        title({ title: 'Devī' }),
        title({ language: 'en' }),
      ]),
    ).toBe('Devi');
    expect(markReconstructedTitle('Devi')).toBe('Devi');
  });

  it('leaves it when the matches disagree', () => {
    expect(
      markReconstructedTitle('Devi', [
        title({}),
        title({ uuid: 'title-2', attestation: undefined }),
      ]),
    ).toBe('Devi');
  });
});
