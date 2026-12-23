/**
 * Equivalents in Negi's dictionary, where they stand before the dash or
 * citation of each sense:
 *
 *   pādyam lo.ko.107
 *   • kri. gacchati — ngas … ahaṃ … mi.ko.12ka/3; gatiḥ — …
 *
 * A sense starts at a bullet or number. Quotations in Tibetan and Sanskrit
 * follow the dash, and nothing marks which language a word is in, so the rules
 * prefer missing a term to storing a quotation as one.
 */

/** Where a sense starts: `•`, `1.` or `ii.`. */
const SENSE = /•|(?:^|\s)(?:\d{1,2}|i{1,3}|iv|vi{0,3}|ix|x)\.(?=\s)/;

/** A work's abbreviation and place in it: `lo.ko.107`, `a.ko.1.3.28`. */
const CITATION = /(?:\p{L}{1,6}\.\s?){1,4}\d/u;

/** Grammar labels before a term, such as `saṃ.`, `vi.` or `bhū.kā.kṛ.`. */
const LABELS =
  /^(?:(?:saṃ|vi|kri|pā|nā|kṛ|avya|pu|strī|na|bhū|kā|vip|dra|pra|sa|u|pa|ā|va|bha|vartta|bhavi|vidhi|ni|sarva|upa)\.\s*)+/u;

const MAX_WORDS = 5;

/** Letters, openings and endings that Wylie has and Sanskrit in IAST does not. */
const WYLIE =
  /[wf]|zh|dz|(?<![eo])['’]|['’](?=[iuo\s]|$)|(?:^|\s)(?:ts|r[kgtdbmnlszjñ]|b[kgcdtszl]|[gm][cdgszjkt]|d[gknmpb]|s[gdbl]|sn[gy]|l[kgcjtdpbh])|(?:g|ng|gs|bs|ms|[bdl])(?=\s|$)/u;

/**
 * A Tibetan word beside another one, as in `nas prathamaḥ`. The second group is
 * from numbered lists, as in `2. sna prathamam`.
 */
export const TIBETAN_WORD =
  /tsh|(?:^|\s)(?:pa|po|ba|bo|mi|nas|du|de|las|don|kyi|gyi)\s|^(?:sna|nya|dri|lus|ser|bra|mar|le|brgya)\s|\s(?:pa|po|ba|bo|nas|du|las|don)$/;

/** Words that open a quotation: "as follows" and "its synonyms". */
const OPENS_QUOTATION = /^(?:tadyathā|tatparyāyāḥ)$/;

const asTerm = (text: string): string | undefined => {
  const term = text
    .replace(/\([^()]*\)|\[[^[\]]*\.[^[\]]*\]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(LABELS, '')
    // `*` marks a reconstruction, `o ` the first part of a compound left out.
    .replace(/^(?:\*|o |tatparyāyāḥ )/, '')
    // An explanation may follow a comma.
    .split(/[,:*]/)[0]
    // `= rtag khyab kūṭasthaḥ` puts a Tibetan synonym before the term.
    .replace(/^= .* (?=\S*[āīūṛṃḥṅñṭḍṇśṣ]\S*$)/, '')
    .split('=')[0]
    .trim();
  if (!term || /[^\p{L}\p{M}'’\s-]/u.test(term)) return undefined;
  if (term.split(' ').length > MAX_WORDS) return undefined;
  if (WYLIE.test(term) || TIBETAN_WORD.test(term)) return undefined;
  if (OPENS_QUOTATION.test(term)) return undefined;
  return term;
};

export const beforeCitationTerms = (text: string): string[] =>
  text.split(SENSE).flatMap((sense) =>
    sense.split(';').flatMap((part, index, parts) => {
      const dash = part.indexOf('—');
      if (dash >= 0) return asTerm(part.slice(0, dash)) ?? [];
      // After the first part, only a dash says that a new term begins.
      if (index > 0) return [];
      const citation = part.search(CITATION);
      if (citation < 0 && parts.length === 1) return [];
      return asTerm(citation < 0 ? part : part.slice(0, citation)) ?? [];
    }),
  );
