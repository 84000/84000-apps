/**
 * Extended Wylie (EWTS) to Tibetan Unicode: the reverse of `toEwts`, reading
 * the house profile and the plain EWTS it is built on.
 */
import { toEwts } from './ewts';
import {
  FINALS,
  NATIVE_STACKS,
  PREFIXES,
  SECOND_SUFFIXES,
  SUFFIXES,
  SYMBOLS,
  TOP,
  TSA_PHRU,
  VOWELS,
} from './ewts-tables';

export interface FromEwtsOptions {
  /**
   * `none` (the default) converts the input as it is. `add` ends the text
   * with a shad as a term or name is written: after ང a tsheg and shad,
   * after ཀ or ག none.
   */
  finalShad?: 'none' | 'add';
}

export interface FromEwtsResult {
  /** The input in Tibetan script. */
  tibetan: string;
  /**
   * Syllables that could not be read, and any difference between the input
   * and the script read back with `toEwts`. Use the script only without them.
   */
  warnings: string[];
}

const char = (cp: number) => String.fromCodePoint(cp);
const invert = (table: Record<number, string>) =>
  Object.fromEntries(
    Object.entries(table).map(([cp, ewts]) => [ewts, char(Number(cp))]),
  );

/** Letters at the top of a stack, by EWTS; stacked forms such as `g+h` spelled out. */
const TOP_CHAR: Record<string, string> = invert(
  Object.fromEntries(Object.entries(TOP).filter(([, l]) => !l.includes('+'))),
);
/** Subjoined letters: the top letter plus 0x50, and the fixed forms. */
const SUB_CHAR: Record<string, string> = {
  ...Object.fromEntries(
    Object.entries(TOP_CHAR)
      .filter(([l]) => l !== 'R')
      .map(([l, c]) => [l, char(codePointOf(c) + 0x50)]),
  ),
  W: 'ྺ',
  Y: 'ྻ',
  R: 'ྼ',
};
const VOWEL_CHAR: Record<string, string> = {
  ...invert(VOWELS),
  a: '',
  I: 'ཱི',
  U: 'ཱུ',
  '-I': 'ཱྀ',
};
const FINAL_CHAR: Record<string, string> = invert(FINALS);
/** Symbols by EWTS. `oM` is left to be read as letters, as a name spells it. */
const SYMBOL_CHAR: Record<string, string> = invert(
  Object.fromEntries(
    Object.entries(SYMBOLS).filter(([, s]) => s !== ' ' && s !== 'oM'),
  ),
);

function codePointOf(c: string): number {
  return c.codePointAt(0) as number;
}

/** A letter token: the stack letters it stands for, and whether it carries a tsa-phru. */
const LETTERS: Record<string, { letters: string[]; caret?: boolean }> = {
  ...Object.fromEntries(
    [...Object.keys(TOP_CHAR), 'W', 'Y']
      .filter((l) => l !== 'a')
      .map((l) => [l, { letters: [l] }]),
  ),
  gh: { letters: ['g', 'h'] },
  dh: { letters: ['d', 'h'] },
  Dh: { letters: ['D', 'h'] },
  bh: { letters: ['b', 'h'] },
  dzh: { letters: ['dz', 'h'] },
  kSh: { letters: ['k', 'Sh'] },
  f: { letters: ['ph'], caret: true },
  v: { letters: ['b'], caret: true },
};

const VOWEL_TOKENS = [
  '-I',
  '-i',
  'ai',
  'au',
  'A',
  'I',
  'U',
  'a',
  'i',
  'u',
  'e',
  'o',
];
const FINAL_TOKENS = Object.keys(FINAL_CHAR).sort(
  (a, b) => b.length - a.length,
);
const LETTER_TOKENS = Object.keys(LETTERS).sort((a, b) => b.length - a.length);

type Token =
  | { kind: 'letter'; letters: string[]; caret: boolean }
  | { kind: 'vowel' | 'final'; value: string }
  | { kind: '+' | '.' | '^' };

/** Split one syllable into tokens, longest match first; null if a character has no reading. */
function tokenize(syllable: string): Token[] | null {
  const tokens: Token[] = [];
  let i = 0;
  const match = (list: string[]) => list.find((t) => syllable.startsWith(t, i));
  while (i < syllable.length) {
    const c = syllable[i];
    if (c === '+' || c === '.' || c === '^') {
      tokens.push({ kind: c });
      i++;
      continue;
    }
    const vowel = match(VOWEL_TOKENS);
    const letter = match(LETTER_TOKENS);
    const final = match(FINAL_TOKENS);
    // `a` is always a vowel here; a stack with no letters is the a-chen.
    if (vowel && (!letter || vowel.length >= letter.length)) {
      tokens.push({ kind: 'vowel', value: vowel });
      i += vowel.length;
    } else if (letter) {
      const { letters, caret = false } = LETTERS[letter];
      tokens.push({ kind: 'letter', letters: [...letters], caret });
      i += letter.length;
    } else if (final) {
      tokens.push({ kind: 'final', value: final });
      i += final.length;
    } else return null;
  }
  return tokens;
}

interface Group {
  letters: string[];
  caret: boolean;
}

/** A run of letters between vowels, as stacks joined by `+` and a `.` after a prefix. */
function groupsOf(run: Token[]): { groups: Group[]; dot: boolean } | null {
  const groups: Group[] = [];
  let dot = false;
  let join = false;
  for (const t of run) {
    if (t.kind === '+') {
      if (!groups.length || join) return null;
      join = true;
    } else if (t.kind === '.') {
      if (groups.length !== 1 || dot) return null;
      dot = true;
    } else if (t.kind === '^') {
      if (!groups.length) return null;
      groups[groups.length - 1].caret = true;
    } else if (t.kind === 'letter') {
      if (join) {
        const last = groups[groups.length - 1];
        last.letters.push(...t.letters);
        last.caret ||= t.caret;
      } else groups.push({ letters: [...t.letters], caret: t.caret });
      join = false;
    } else return null;
  }
  return join ? null : { groups, dot };
}

/** Groups that make one stack: one `+` chain, or single letters stacked natively. */
function asStack(groups: Group[]): Group | null {
  if (groups.length === 1) return groups[0];
  if (groups.some((g) => g.letters.length > 1 || g.caret)) return null;
  const letters = groups.map((g) => g.letters[0]);
  return NATIVE_STACKS.has(letters.join('+'))
    ? { letters, caret: false }
    : null;
}

const single = (g: Group) =>
  g.letters.length === 1 && !g.caret ? g.letters[0] : null;

/** The run before a syllable's first vowel: an optional prefix, then its stack. */
function leading(run: Token[]): { prefix?: string; stack: Group } | null {
  const parsed = groupsOf(run);
  if (!parsed) return null;
  const { groups, dot } = parsed;
  if (!dot) {
    const stack = asStack(groups);
    if (stack) return { stack };
  }
  const prefix = groups.length > 1 ? single(groups[0]) : null;
  const stack = prefix ? asStack(groups.slice(1)) : null;
  if (
    prefix &&
    stack &&
    PREFIXES[prefix]?.has(stack.letters.join('+').replace(/\+w/g, ''))
  )
    return { prefix, stack };
  return null;
}

function stackChars(stack: Group | null): string {
  if (!stack) return TOP_CHAR['a'];
  const [top, ...subs] = stack.letters;
  const chars = [TOP_CHAR[top], ...subs.map((l) => SUB_CHAR[l])];
  if (chars.some((c) => c === undefined)) throw new Error('no letter');
  return chars.join('') + (stack.caret ? char(TSA_PHRU) : '');
}

function vowelChars(vowels: string[]): string {
  // The long-vowel sign comes before any other vowel sign.
  const chars = vowels.map((v) => VOWEL_CHAR[v]);
  return chars.sort((a, b) => Number(b === 'ཱ') - Number(a === 'ཱ')).join('');
}

/** One tsheg-bar in Tibetan script, or null if it is not one EWTS can spell. */
function syllable(text: string): string | null {
  const tokens = tokenize(text);
  if (!tokens) return null;
  const out: string[] = [];
  let run: Token[] = [];
  let first = true;
  let i = 0;
  while (i < tokens.length) {
    const t = tokens[i];
    if (t.kind !== 'vowel') {
      if (t.kind === 'final') return null;
      run.push(t);
      i++;
      continue;
    }
    const vowels: string[] = [];
    while (tokens[i]?.kind === 'vowel') {
      vowels.push((tokens[i] as { value: string }).value);
      i++;
      if (tokens[i]?.kind === '+' && tokens[i + 1]?.kind === 'vowel') i++;
    }
    const finals: string[] = [];
    while (tokens[i]?.kind === 'final')
      finals.push((tokens[i++] as { value: string }).value);
    let stack: Group | null = null;
    if (run.length) {
      if (first) {
        const lead = leading(run);
        if (!lead) return null;
        if (lead.prefix) out.push(TOP_CHAR[lead.prefix]);
        stack = lead.stack;
      } else {
        const parsed = groupsOf(run);
        stack = parsed && !parsed.dot ? asStack(parsed.groups) : null;
        if (!stack) return null;
      }
    }
    out.push(
      stackChars(stack),
      vowelChars(vowels),
      ...finals.map((f) => FINAL_CHAR[f]),
    );
    run = [];
    first = false;
  }
  if (first) return null;
  if (run.length) {
    // Suffixes: one letter, or two where the second may follow the first.
    const parsed = groupsOf(run);
    const letters = parsed?.dot ? [] : (parsed?.groups.map(single) ?? []);
    const [s1, s2] = letters;
    const ok =
      letters.length >= 1 &&
      letters.length <= 2 &&
      !!s1 &&
      SUFFIXES.has(s1) &&
      (letters.length === 1 || (!!s2 && !!SECOND_SUFFIXES[s2]?.has(s1)));
    if (!ok) return null;
    out.push(...(letters as string[]).map((l) => TOP_CHAR[l]));
  }
  return out.join('');
}

/** EWTS as `toEwts` writes it, for comparing: one apostrophe, single spaces. */
const normal = (ewts: string) =>
  ewts
    .replace(/['‘]/g, '’')
    .replace(/\s+/g, ' ')
    .replace(/[\s/]+$/, '')
    .trim();

const TSHEG = '་';
const SHAD = '།';

function withShad(text: string): string {
  // A shad the input already ends with is not written twice.
  const tibetan = text.replace(/[\s\u0f0b\u0f0d\u0f0e]+$/u, '');
  if (!tibetan || /[ཀག]$/.test(tibetan)) return tibetan;
  if (tibetan.endsWith('ང')) return `${tibetan}${TSHEG}${SHAD}`;
  return `${tibetan}${SHAD}`;
}

/**
 * Convert EWTS to Tibetan script, reporting syllables it can't read and any
 * input the script does not give back through `toEwts`.
 */
export function fromEwtsWithWarnings(
  ewts: string,
  options: FromEwtsOptions = {},
): FromEwtsResult {
  const warnings: string[] = [];
  const out: string[] = [];
  const text = ewts.normalize('NFC').replace(/[’‘]/g, "'").trim();
  // Syllables and the separators between them: spaces become tshegs, except
  // beside a shad, where a space stays a space.
  const parts = text.split(/(\/+|\s+)/).filter((p) => p !== '');
  parts.forEach((part, n) => {
    if (/^\s+$/.test(part)) {
      const shadBeside =
        /\//.test(parts[n - 1] ?? '') || /\//.test(parts[n + 1] ?? '');
      out.push(shadBeside ? ' ' : TSHEG);
    } else if (/^\/+$/.test(part)) {
      out.push(
        part.length === 2 ? SYMBOL_CHAR['//'] : SHAD.repeat(part.length),
      );
    } else if (SYMBOL_CHAR[part] !== undefined) {
      out.push(SYMBOL_CHAR[part]);
    } else if (/^[0-9]+$/.test(part)) {
      out.push([...part].map((d) => SYMBOL_CHAR[d]).join(''));
    } else {
      let read: string | null = null;
      try {
        read = syllable(part);
      } catch {
        read = null;
      }
      if (read === null) {
        warnings.push(
          `"${part.replace(/'/g, '’')}" is not a syllable EWTS can spell.`,
        );
        out.push(part);
      } else out.push(read);
    }
  });
  let tibetan = out.join('');
  if (!warnings.length) {
    const back = toEwts(tibetan, { finalShad: 'drop' });
    if (normal(back) !== normal(ewts))
      warnings.push(
        `The script reads back as "${normal(back)}", not "${normal(ewts)}".`,
      );
  }
  if (options.finalShad === 'add') tibetan = withShad(tibetan);
  return { tibetan, warnings };
}

/** Convert EWTS to Tibetan script. Check `fromEwtsWithWarnings` before relying on it. */
export function fromEwts(ewts: string, options: FromEwtsOptions = {}): string {
  return fromEwtsWithWarnings(ewts, options).tibetan;
}
