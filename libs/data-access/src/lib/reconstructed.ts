import { formatAttestation } from './glossary/entry/definition';
import {
  isReconstructed,
  TITLE_ATTESTATIONS,
  type Titles,
  type TitleType,
} from './types/title';

/** The label `sanskrit_attested` puts after a reconstructed name. */
const RECONSTRUCTED_LABEL = new RegExp(
  ` \\((${TITLE_ATTESTATIONS.map(formatAttestation).join('|')})\\)$`,
);

const withoutAsterisk = (name: string) => name.replace(/^\*+/, '');

/**
 * The names a labelled Sanskrit list (`sanskrit_attested`) says are
 * reconstructed, without label or asterisk. Names are separated by ", ", which
 * no reconstructed name contains.
 */
export const reconstructedNamesIn = (attested?: string | null): string[] => {
  const names = (attested?.split(', ') ?? [])
    .filter((item) => RECONSTRUCTED_LABEL.test(item))
    .map((item) => withoutAsterisk(item.replace(RECONSTRUCTED_LABEL, '')));
  return [...new Set(names)];
};

/** `name` with the one asterisk that marks a reconstruction. */
export const markReconstructed = (name: string): string =>
  `*${withoutAsterisk(name)}`;

/**
 * A ", "-separated Sanskrit list as a view shows it, with an asterisk before
 * each reconstructed name: one whose label says so, or one of `reconstructed`.
 */
export const markReconstructedNames = (
  sanskrit: string,
  reconstructed?: readonly string[] | null,
): string => {
  const names = new Set(reconstructed);
  return sanskrit
    .split(', ')
    .map((item) =>
      RECONSTRUCTED_LABEL.test(item) || names.has(withoutAsterisk(item))
        ? markReconstructed(item)
        : item,
    )
    .join(', ');
};

/** The title types a title page draws its lines from. */
const TITLE_PAGE_TYPES: readonly TitleType[] = [
  'mainTitle',
  'longTitle',
  'subtitle',
];

/**
 * A Sanskrit title as the title page shows it: marked when every Sanskrit
 * title-page title of the work with that wording is reconstructed, and left
 * alone when none has it or they disagree.
 */
export const markReconstructedTitle = (
  content: string,
  titles: Titles = [],
): string => {
  const matches = titles.filter(
    (title) =>
      title.language === 'Sa-Ltn' &&
      title.title === content &&
      TITLE_PAGE_TYPES.includes(title.type),
  );
  return matches.length &&
    matches.every((title) => isReconstructed(title.attestation))
    ? markReconstructed(content)
    : content;
};
