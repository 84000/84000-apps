/**
 * Blank passages: an unlabelled passage with no text, such as the one that
 * carries a work's first folio, bampo and volume markers above its first
 * numbered passage. The reader hides one when nothing in it would be drawn
 * under its current settings, so it leaves no gap.
 *
 * Text emptiness can't be read from CSS, so a reader row that is blank carries
 * `data-blank-passage`, and CSS hides it unless it holds a marker the current
 * settings still draw. The editor never sets the attribute, so it always shows
 * the passage and its markers.
 */
export const BLANK_PASSAGE_ATTRIBUTE = 'data-blank-passage';

/** Whether a passage label is missing, empty or whitespace. */
export const hasNoLabel = (label?: string | null) => !label?.trim();

/**
 * Whether a passage is blank: no label, and empty or whitespace text. Markers
 * are atoms with no text, so they don't count as text.
 */
export const isBlankPassage = ({
  label,
  text,
}: {
  label?: string | null;
  text: string;
}) => hasNoLabel(label) && !text.trim();

/**
 * What a row draws whatever the settings: media (ProseMirror's separator `img`
 * draws nothing), the Tibetan beside it in Compare, and links from passages
 * that refer to it.
 */
const ALWAYS =
  'img:not(.ProseMirror-separator), audio, video, ' +
  '.passage-compare-source:not(.hidden), [data-passage-reference]';

/**
 * What a blank passage can draw: its atoms, since it has no text, and the
 * above. design-system `components.css` repeats these lists for when no Toh
 * rule is drawn; keep them in step.
 */
const MARKERS = `.mention-link, .end-note-link, ${ALWAYS}`;

/** What focus mode still draws: it hides folio and endnote markers. */
const FOCUS_MARKERS = `.mention-link:not([entity-type='folio']), ${ALWAYS}`;

/**
 * The rules that hide a blank passage when every marker in it is hidden,
 * given the selector for markup hidden for the active Toh: one for the
 * reader's default view and one for focus mode. A marker counts as hidden if
 * it, or an element around it, matches `tohHidden`.
 *
 * Kept as separate rules so a browser that can't parse them (no `:has()`)
 * drops only these, never the Toh rule beside them.
 */
export const blankPassageRules = (tohHidden: string): string[] => {
  const shown = (markers: string) =>
    `:is(${markers}):not(${tohHidden}, ${tohHidden} *)`;
  return [
    `[${BLANK_PASSAGE_ATTRIBUTE}]:not(:has(${shown(MARKERS)})) { display: none; }`,
    `.focus-mode [${BLANK_PASSAGE_ATTRIBUTE}]:not(:has(${shown(FOCUS_MARKERS)})) { display: none; }`,
  ];
};
