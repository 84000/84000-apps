/** Attestations a glossary name may carry, as apply-work-edits takes them. */
export const ATTESTATIONS = [
  'attestedSource',
  'attestedDictionary',
  'attestedOther',
  'attestedApproximate',
  'reconstructedPhonetic',
  'reconstructedSemantic',
  'sourceUnspecified',
] as const;

export type Attestation = (typeof ATTESTATIONS)[number];

const CODES: Record<string, Attestation> = {
  as: 'attestedSource',
  ad: 'attestedDictionary',
  ao: 'attestedOther',
  aa: 'attestedApproximate',
  rp: 'reconstructedPhonetic',
  rs: 'reconstructedSemantic',
  su: 'sourceUnspecified',
};

/** A mark's letters, lowercased: `Attested Source` and `attestedSource` agree. */
const letters = (mark: string) => mark.toLowerCase().replace(/[^a-z]/g, '');

const BY_LETTERS = new Map<string, Attestation>([
  ...ATTESTATIONS.map((a) => [letters(a), a] as [string, Attestation]),
  ...Object.entries(CODES),
]);

/**
 * The attestation a mark names: an attestation value, its label
 * (`Attested Source`), its two-letter code (`AS`, `RP`), or a mark the
 * table's mapping adds. `null` when the mark is not one of these.
 */
export function readMark(
  mark: string,
  extra: Record<string, Attestation> = {},
): Attestation | null {
  const trimmed = mark.trim();
  if (trimmed in extra) return extra[trimmed];
  return BY_LETTERS.get(letters(trimmed)) ?? null;
}

/** A name with its mark split off. */
export interface MarkedName {
  content: string;
  /** The mark as written, without its brackets; null when the name has none. */
  mark: string | null;
}

const TRAILING = /^(.*?)\s*[([]([^()[\]]*)[)\]]\s*$/s;
const LEADING = /^([*†?]+)\s*(.*)$/s;

/**
 * Split a name from its attestation mark: a trailing `(…)` or `[…]`, or a
 * leading `*`, `†` or `?`.
 */
export function splitMark(name: string): MarkedName {
  const trailing = TRAILING.exec(name);
  if (trailing && trailing[1])
    return { content: trailing[1].trim(), mark: trailing[2].trim() };
  const leading = LEADING.exec(name);
  if (leading && leading[2])
    return { content: leading[2].trim(), mark: leading[1] };
  return { content: name.trim(), mark: null };
}
