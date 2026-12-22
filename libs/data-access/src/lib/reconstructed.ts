import { formatAttestation } from './glossary/entry/definition';
import { TITLE_ATTESTATIONS } from './types/title';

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
