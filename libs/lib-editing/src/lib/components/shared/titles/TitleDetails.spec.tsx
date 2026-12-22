import { render, screen } from '@testing-library/react';
import type { Imprint } from '@eightyfourthousand/data-access';
import { TitleDetails } from './TitleDetails';

const imprint = (overrides: Partial<Imprint> = {}): Imprint => ({
  uuid: 'work-1',
  toh: 'Toh 4568-3',
  isAuthorContested: false,
  license: {},
  mainTitles: { en: 'Main English' },
  longTitles: {
    bo: 'གསུམ་པ།',
    'Bo-Ltn': 'gsum pa',
    en: 'The Third Well-Spoken Branch',
    'Sa-Ltn': 'Ārya Sūtra',
  },
  ...overrides,
});

/** The text of each title-page line, in document order. */
const lines = (container: HTMLElement) =>
  Array.from(container.firstElementChild?.children ?? []).map(
    (child) => child.textContent,
  );

describe('TitleDetails', () => {
  it('renders each subtitle beneath the title in its language', () => {
    const { container } = render(
      <TitleDetails
        imprint={imprint({
          subtitles: {
            en: 'Chapter 3 of the Catalog',
            bo: 'ལེའུ་གསུམ་པ།',
          },
        })}
      />,
    );

    expect(lines(container)).toEqual([
      'གསུམ་པ།',
      'ལེའུ་གསུམ་པ།',
      'gsum pa',
      'The Third Well-Spoken Branch',
      'Chapter 3 of the Catalog',
      'Ārya Sūtra',
      '· Toh 4568-3 ·',
    ]);
  });

  it('sets subtitles upright, keeping the Tibetan font for Tibetan', () => {
    render(
      <TitleDetails
        imprint={imprint({
          subtitles: {
            en: 'English subtitle',
            'Sa-Ltn': 'Sanskrit subtitle',
            bo: 'ལེའུ།',
          },
        })}
      />,
    );

    const classes = (text: string) => screen.getByText(text).classList;
    expect(classes('English subtitle').contains('italic')).toBe(false);
    expect(classes('Sanskrit subtitle').contains('italic')).toBe(false);
    expect(classes('Ārya Sūtra').contains('italic')).toBe(true);
    expect(classes('ལེའུ།').contains('font-tibetan')).toBe(true);
  });

  it('places a subtitle under the main-title fallback when there is no long title', () => {
    const { container } = render(
      <TitleDetails
        imprint={imprint({
          longTitles: {},
          subtitles: { en: 'Chapter 1 of the Catalog' },
        })}
      />,
    );

    expect(lines(container)).toEqual([
      'Main English',
      'Chapter 1 of the Catalog',
      '· Toh 4568-3 ·',
    ]);
  });

  it('renders the title page unchanged when there are no subtitles', () => {
    const { container } = render(<TitleDetails imprint={imprint()} />);

    expect(lines(container)).toEqual([
      'གསུམ་པ།',
      'gsum pa',
      'The Third Well-Spoken Branch',
      'Ārya Sūtra',
      '· Toh 4568-3 ·',
    ]);
  });
});

describe('TitleDetails reconstructed titles', () => {
  const sanskrit = (
    title: string,
    attestation?: 'reconstructedPhonetic' | 'reconstructedSemantic',
  ) => ({
    uuid: title,
    title,
    language: 'Sa-Ltn' as const,
    type: 'longTitle' as const,
    attestation,
  });

  it('marks a reconstructed Sanskrit long title and subtitle', () => {
    const { container } = render(
      <TitleDetails
        imprint={imprint({ subtitles: { 'Sa-Ltn': 'Sanskrit subtitle' } })}
        titles={[
          sanskrit('Ārya Sūtra', 'reconstructedPhonetic'),
          sanskrit('Sanskrit subtitle', 'reconstructedSemantic'),
        ]}
      />,
    );

    expect(lines(container).slice(3, 5)).toEqual([
      '*Ārya Sūtra',
      '*Sanskrit subtitle',
    ]);
  });

  it('marks a reconstructed main title standing in for the long one', () => {
    render(
      <TitleDetails
        imprint={imprint({
          longTitles: {},
          mainTitles: { 'Sa-Ltn': 'Devi' },
        })}
        titles={[sanskrit('Devi', 'reconstructedSemantic')]}
      />,
    );

    expect(screen.getByText('*Devi')).toBeTruthy();
  });

  it.each([
    ['no title has that wording', [sanskrit('Ārya', 'reconstructedPhonetic')]],
    [
      'the titles with that wording disagree',
      [sanskrit('Ārya Sūtra', 'reconstructedPhonetic'), sanskrit('Ārya Sūtra')],
    ],
    ['the title is directly attested', [sanskrit('Ārya Sūtra')]],
  ])('shows no asterisk when %s', (_case, titles) => {
    render(<TitleDetails imprint={imprint()} titles={titles} />);

    expect(screen.getByText('Ārya Sūtra')).toBeTruthy();
  });
});
