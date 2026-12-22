import { Parser } from 'htmlparser2';

import { findLiteralOccurrences } from '../replace';

/** Where an occurrence sits in a fragment's text, in UTF-16 code units. */
export type HtmlTextOccurrence = { start: number; end: number };

/** Elements whose edges end a line of text, so no occurrence spans one. */
const BREAKS = new Set(['p', 'div', 'note', 'br']);

/** Attributes that make an element a link, which needs its text. */
const LINK_ATTRIBUTES = [
  'href',
  'data-href',
  'data-glossary-id',
  'data-ref',
  'entity',
  'glossary',
  'target',
  'ref',
];

/** One stretch of text, and the markup it was read from. */
type Chunk = {
  text: string;
  /** Offset of the text in the fragment's text. */
  start: number;
  /** Where its source sits in the HTML. */
  htmlStart: number;
  htmlEnd: number;
  /** The text is its source, character for character: it holds no entity. */
  verbatim: boolean;
};

type ParsedText = {
  text: string;
  chunks: Chunk[];
  /** Stretches no break or mention interrupts, as `[start, end)` offsets. */
  runs: HtmlTextOccurrence[];
  /** The text each comment mark and link covers. */
  anchors: HtmlTextOccurrence[];
};

/**
 * Reads a fragment's text as the sanitizer does. A break reads as a line feed
 * unless it starts the text or follows a space. A mention's label belongs to
 * what it links to, so it is in the text but in no run.
 */
const parseText = (html: string): ParsedText => {
  const parsed: ParsedText = { text: '', chunks: [], runs: [], anchors: [] };
  const open: { mention: boolean; anchor: HtmlTextOccurrence | null }[] = [];
  let runStart = 0;
  let afterBreak = true;
  let mentions = 0;

  const endRun = (atBreak: boolean) => {
    const end = parsed.text.length;
    if (mentions || end <= runStart) return;
    // The space between one block and the next is layout, not text.
    const layout = atBreak && afterBreak;
    if (layout && !parsed.text.slice(runStart, end).trim()) return;
    parsed.runs.push({ start: runStart, end });
  };
  const breakLine = () => {
    endRun(true);
    afterBreak = true;
    if (/\S$/.test(parsed.text)) parsed.text += '\n';
    runStart = parsed.text.length;
  };

  const parser = new Parser(
    {
      onopentag(name, attributes) {
        const mention = attributes['data-type'] === 'mention';
        const start = parsed.text.length;
        const anchor =
          attributes['type'] === 'comment' ||
          LINK_ATTRIBUTES.some((attribute) => attribute in attributes)
            ? { start, end: start }
            : null;
        if (anchor) parsed.anchors.push(anchor);
        open.push({ mention, anchor });
        if (BREAKS.has(name)) breakLine();
        if (mention) {
          endRun(false);
          mentions += 1;
        }
      },
      ontext(text) {
        const htmlStart = parser.startIndex;
        const htmlEnd = parser.endIndex + 1;
        const previous = parsed.chunks.at(-1);
        if (previous && htmlEnd <= htmlStart) {
          // An entity for two characters comes as two texts from one source.
          previous.text += text;
          previous.verbatim = false;
          parsed.text += text;
          return;
        }
        parsed.chunks.push({
          text,
          start: parsed.text.length,
          htmlStart,
          htmlEnd,
          verbatim: html.slice(htmlStart, htmlEnd) === text,
        });
        parsed.text += text;
      },
      onclosetag(name) {
        const closed = open.pop();
        if (closed?.anchor) closed.anchor.end = parsed.text.length;
        if (closed?.mention) {
          mentions -= 1;
          afterBreak = false;
          runStart = parsed.text.length;
        }
        if (BREAKS.has(name) && name !== 'br') breakLine();
      },
    },
    { recognizeSelfClosing: true },
  );
  parser.end(html);
  endRun(true);
  return parsed;
};

/** The stretches of text an occurrence covers, whole or in part. */
const chunksOf = (
  { chunks }: ParsedText,
  { start, end }: HtmlTextOccurrence,
): Chunk[] =>
  chunks.filter(
    (chunk) => chunk.start < end && chunk.start + chunk.text.length > start,
  );

/**
 * Which of the stretches of text an occurrence covers takes the replacement:
 * the first, unless that would leave a comment mark or link with no text to
 * hold on to. Undefined when no stretch keeps all of them.
 */
const targetOf = (
  parsed: ParsedText,
  occurrence: HtmlTextOccurrence,
): Chunk | undefined => {
  const covered = parsed.anchors.filter(
    ({ start, end }) =>
      end > start && start >= occurrence.start && end <= occurrence.end,
  );
  return chunksOf(parsed, occurrence).find((chunk) =>
    covered.every(
      ({ start, end }) => chunk.start >= start && chunk.start < end,
    ),
  );
};

const occurrencesIn = (
  parsed: ParsedText,
  searchText: string,
): HtmlTextOccurrence[] =>
  parsed.runs
    .flatMap((run) =>
      findLiteralOccurrences(
        parsed.text.slice(run.start, run.end),
        searchText,
      ).map(({ start, end }) => ({
        start: run.start + start,
        end: run.start + end,
      })),
    )
    .filter((occurrence) => targetOf(parsed, occurrence));

/**
 * The text of an HTML fragment, and where `searchText` occurs in it, exactly
 * and case-sensitively. Tags, attributes and HTML comments are not text, and
 * an entity is the character it stands for. An occurrence may run across
 * inline markup, but not from one block to the next, nor into a mention. One
 * that covers several comment marks or links is left out: a replacement could
 * keep only one of them.
 */
export const findHtmlTextOccurrences = (
  html: string,
  searchText: string,
): { text: string; occurrences: HtmlTextOccurrence[] } => {
  const parsed = parseText(html);
  return { text: parsed.text, occurrences: occurrencesIn(parsed, searchText) };
};

const escapeText = (text: string) =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

type HtmlEdit = { start: number; end: number; text: string };

/** The parts of an occurrence's source to replace, one per stretch of text. */
const editsFor = (
  parsed: ParsedText,
  occurrence: HtmlTextOccurrence,
  replacement: string,
): HtmlEdit[] => {
  const target = targetOf(parsed, occurrence);
  return chunksOf(parsed, occurrence).map((chunk) => {
    const from = Math.max(occurrence.start - chunk.start, 0);
    const to = Math.min(occurrence.end - chunk.start, chunk.text.length);
    const text = chunk === target ? replacement : '';
    return chunk.verbatim
      ? { start: chunk.htmlStart + from, end: chunk.htmlStart + to, text }
      : {
          start: chunk.htmlStart,
          end: chunk.htmlEnd,
          // An entity goes as a whole, so what it held besides is written out.
          text:
            escapeText(chunk.text.slice(0, from)) +
            text +
            escapeText(chunk.text.slice(to)),
        };
  });
};

/**
 * Replaces occurrences of `searchText` in an HTML fragment's text, as
 * `findHtmlTextOccurrences` finds them: all of them, or only the one at
 * `start`. The replacement is plain text. An occurrence that runs across
 * markup is replaced as a whole, and every tag stays as it is.
 */
export const replaceHtmlText = ({
  html,
  searchText,
  replaceText,
  start,
}: {
  html: string;
  searchText: string;
  replaceText: string;
  start?: number;
}): { html: string; replacementsApplied: number } => {
  const parsed = parseText(html);
  const targets = occurrencesIn(parsed, searchText).filter(
    (occurrence) => start === undefined || occurrence.start === start,
  );
  const replacement = escapeText(replaceText);
  let out = '';
  let last = 0;
  for (const edit of targets.flatMap((occurrence) =>
    editsFor(parsed, occurrence, replacement),
  )) {
    out += html.slice(last, edit.start) + edit.text;
    last = edit.end;
  }
  return {
    html: out + html.slice(last),
    replacementsApplied: targets.length,
  };
};
