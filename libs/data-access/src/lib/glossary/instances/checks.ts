/**
 * Pure checks for glossary-instance review: the Tibetan, text and passage
 * checks the Glossary Builder applies to an instance.
 */

/** A passage, as the checks read it. */
export interface CheckPassage {
  uuid: string;
  type: string | null;
  content: string;
}

/** An instance, or a match, of an entry in a passage. */
export interface CheckInstance {
  passageUuid: string;
  start: number;
  end: number;
  /** The entry's root uuid. */
  entry: string;
}

/** Whether an entry's Tibetan occurs in a passage's aligned Tibetan. */
export type TibetanStatus =
  | 'found'
  | 'not-found'
  | 'not-aligned'
  | 'no-tibetan';

/** The result of looking for an entry's Tibetan in a passage. */
export interface TibetanMatch {
  status: TibetanStatus;
  /** Offsets of the best match in the passage's aligned Tibetan. */
  start?: number;
  end?: number;
}

/** The Tibetan syllable separator. */
export const TSHEG = '་';
const SYLLABLE_SPLIT = /[་།༔༎\s]+/;
const DROPPED_FINALS = new Set(['པ', 'བ', 'པོ', 'བོ', 'མ', 'མོ']);
const HYPHENS = '-‐‑';

/** The forms of a Tibetan name to look for: particle-trimmed, plus genitive variants. */
export function tibetanSearchForms(script: string): string[] {
  const syllables = script.split(SYLLABLE_SPLIT).filter(Boolean);
  if (
    syllables.length > 1 &&
    DROPPED_FINALS.has(syllables[syllables.length - 1])
  ) {
    const trimmed = syllables.slice(0, -1);
    if (trimmed.length > 1) syllables.pop();
  }
  const base = syllables.join(TSHEG);
  if (!base) return [];
  const forms = new Set<string>([base]);
  const yi = `${base}${TSHEG}`.replace(/་ཡི་/g, 'འི་').replace(/་$/, '');
  forms.add(yi);
  forms.add(base.replace(/་(?:ཀྱི|གྱི|གི)/g, ''));
  return [...forms].filter(Boolean);
}

/** Whether `forms` (already expanded) occur in the aligned Tibetan; the longest, earliest match wins. */
export function matchTibetan(
  forms: string[],
  aligned: string | null,
): TibetanMatch {
  if (aligned === null) return { status: 'not-aligned' };
  if (!forms.length) return { status: 'no-tibetan' };
  let best: { start: number; end: number } | null = null;
  for (const form of forms) {
    const at = aligned.indexOf(form);
    if (at < 0) continue;
    const len = form.length;
    if (!best || len > best.end - best.start)
      best = { start: at, end: at + len };
  }
  return best ? { status: 'found', ...best } : { status: 'not-found' };
}

/** Expanded search forms for several Tibetan names (script, not Wylie). */
export const tibetanFormsFor = (scripts: string[]): string[] => [
  ...new Set(scripts.flatMap(tibetanSearchForms)),
];

/** A key naming an instance's span, whatever its entry. */
export const spanKey = (
  i: Pick<CheckInstance, 'passageUuid' | 'start' | 'end'>,
) => `${i.passageUuid}|${i.start}|${i.end}`;

/** Span keys that more than one entry claims. */
export function sharedSpanKeys(instances: CheckInstance[]): Set<string> {
  const entries = new Map<string, Set<string>>();
  for (const i of instances) {
    const key = spanKey(i);
    const set = entries.get(key);
    if (set) set.add(i.entry);
    else entries.set(key, new Set([i.entry]));
  }
  const out = new Set<string>();
  for (const [key, set] of entries) if (set.size > 1) out.add(key);
  return out;
}

/** Whether a capitalized English name is linked on lowercase text. */
export const isProperNameInLowercase = (english: string, text: string) =>
  /^\p{Lu}/u.test(english.trim()) && /^\p{Ll}/u.test(text.trim());

/** Whether a hyphen touches either end of the span. */
export function isInCompound(
  content: string,
  start: number,
  end: number,
): boolean {
  const before = start > 0 ? content[start - 1] : '';
  const after = end < content.length ? content[end] : '';
  return (
    (!!before && HYPHENS.includes(before)) ||
    (!!after && HYPHENS.includes(after))
  );
}

/** A half-open range of a passage's content. */
export interface SpanRange {
  start: number;
  end: number;
}

/** Whether the span lies wholly inside one of `spans`. */
export const isInsideAny = (
  spans: SpanRange[] | undefined,
  start: number,
  end: number,
) => !!spans?.some((s) => s.start <= start && end <= s.end);

/** Whether the passage is an endnote. */
export const isEndnote = (passage: Pick<CheckPassage, 'type'>) =>
  passage.type === 'endnotes';

/** Front or back matter: any passage that is neither translation nor endnotes. */
export const isFrontBackMatter = (passage: Pick<CheckPassage, 'type'>) =>
  passage.type !== 'translation' && passage.type !== 'endnotes';

/** A review row applies only while the passage still has its recorded text at those offsets. */
export const reviewApplies = (
  passage: Pick<CheckPassage, 'content'> | undefined,
  start: number,
  end: number,
  text: string,
) => !!passage && passage.content.slice(start, end) === text;
