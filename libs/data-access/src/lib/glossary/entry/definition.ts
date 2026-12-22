import {
  GLOSSARY_DEFINITION_ALLOWLIST,
  htmlHasText,
  sanitizeHtml,
  stripDefinitionSources,
} from '../../html';
import { stripCommentMarks } from '../../html/comment-marks';

/**
 * A definition as it is written: reduced to the glossary allowlist, and `null`
 * when no text is left. Text copied from a published definition loses the
 * wrappers that mark its sources: only publishing adds them.
 */
export const storedGlossaryDefinition = (
  definition: string | null,
): string | null => {
  if (definition === null) return null;
  const html = sanitizeHtml({
    html: stripDefinitionSources(definition),
    allowlist: GLOSSARY_DEFINITION_ALLOWLIST,
    trim: false,
  });
  return htmlHasText(html) ? html : null;
};

/** Plain text of a definition, as the glossary view compares them. */
const stripHtml = (html: string): string =>
  html
    .replace(/<[^>]*>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();

/** Port of the database's `format_attestation(text, true)`. */
export const formatAttestation = (text: string | null): string | null => {
  if (text == null || !text.trim()) return null;
  const v = text
    .trim()
    .replace(/\s+/g, ' ')
    .replace(/([\p{Ll}\p{Nd}])(\p{Lu})/gu, '$1 $2')
    .replace(/(\p{Lu}+)(\p{Lu}\p{Ll})/gu, '$1 $2')
    .replace(/\s+([,;:.)\]}])/g, '$1')
    .replace(/([,;:])([^\s)\]}])/g, '$1 $2')
    .replace(/\s*[-–—]+\s*/g, ' – ')
    .replace(/\(\s+/g, '(')
    .replace(/\s+\)/g, ')')
    .replace(/\[\s+/g, '[')
    .replace(/\s+\]/g, ']')
    .replace(/\{\s+/g, '{')
    .replace(/\s+\}/g, '}')
    .replace(/\s+/g, ' ')
    .trim();
  // initcap: first letter of each alphanumeric run upper, the rest lower.
  return v
    .toLowerCase()
    .replace(
      /(^|[^\p{L}\p{N}])(\p{L})/gu,
      (_, before, letter) => before + letter.toUpperCase(),
    );
};

const STANDARD_RENDS = new Set([
  'appendWithStandard',
  'prependWithStandard',
  'bothWithStandard',
]);

/** Whether a definition's text already quotes the standard definition. */
const quotesStandard = (own: string | null, standard: string | null) =>
  !!(standard ?? '').trim() &&
  stripHtml((own ?? '').trim()).includes(stripHtml((standard ?? '').trim()));

/**
 * What an entry's row shows of the definition: the entry's own (editable),
 * and the standard one, read-only, before or after it.
 */
export type DefinitionLayout = {
  own: boolean;
  standard: 'before' | 'after' | null;
};

/**
 * How the glossary row lays out the definition so that it reads as
 * `termDefinition` does: `overrideWithStandard` shows only the standard;
 * append and prepend (and `both`, as the view treats it) show the standard
 * beside the entry's own, which stays editable. The standard is left out where
 * the view adds none: the own text already quotes it, or either side is null.
 */
export const definitionLayout = (
  storedDefinition: string | null,
  standardDefinition: string | null,
  rend: string | null,
): DefinitionLayout => {
  if (rend === 'overrideWithStandard') {
    return { own: false, standard: 'before' };
  }
  if (!rend || !STANDARD_RENDS.has(rend)) {
    return { own: true, standard: null };
  }
  const own = storedDefinition && stripCommentMarks(storedDefinition);
  if (
    own == null ||
    standardDefinition == null ||
    quotesStandard(own, standardDefinition)
  ) {
    return { own: true, standard: null };
  }
  return {
    own: true,
    standard: rend === 'appendWithStandard' ? 'after' : 'before',
  };
};

/**
 * The definition the view shows, combining the work's and the authority's.
 * Comment marks are unwrapped, as the database's derivation does: comments are
 * draft-only, and readers never see them.
 */
export const termDefinition = (
  storedDefinition: string | null,
  standardDefinition: string | null,
  rend: string | null,
): string => {
  const glossaryDefinition =
    storedDefinition && stripCommentMarks(storedDefinition);
  if (rend === 'overrideWithStandard') return standardDefinition ?? '';
  if (rend && STANDARD_RENDS.has(rend)) {
    if (quotesStandard(glossaryDefinition, standardDefinition)) {
      return glossaryDefinition ?? '';
    }
    // SQL concatenation with a null operand is null, which the view coalesces to ''.
    if (glossaryDefinition == null || standardDefinition == null) return '';
    return rend === 'appendWithStandard'
      ? `${glossaryDefinition} ${standardDefinition}`
      : `${standardDefinition} ${glossaryDefinition}`;
  }
  return glossaryDefinition ?? '';
};
