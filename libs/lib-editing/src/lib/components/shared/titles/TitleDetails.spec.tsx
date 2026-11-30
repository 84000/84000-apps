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
