import { getSchema, type JSONContent } from '@tiptap/core';
import { detectMarkerType } from '@tiptap/extension-list';
import { MarkdownManager } from '@tiptap/markdown';
import { Node as PMNode, type Schema } from '@tiptap/pm/model';
import { createMarkdownExtensions } from './markdown-extensions';
import { formatMarkdown } from './markdown-format';

/**
 * Markdown parse/serialize over the markdown-safe subset, plus the fidelity
 * guard: edit richly only what saves as Prettier would format it, and never
 * write an unchanged document.
 */

/** Which text nodes an escape applies to: none, a set of them, or all. */
type Escaping = ReadonlySet<JSONContent> | 'all' | null;

type Codec = {
  schema: Schema;
  manager: MarkdownManager;
  /** Which text is escaped fully. */
  escaping: Escaping;
  /** Which escaped text also escapes letter and roman list markers. */
  letters: Escaping;
};

let codec: Codec | undefined;

/** Built on first use, so importing the library does no markdown work. */
const getCodec = (): Codec => {
  if (!codec) {
    const extensions = createMarkdownExtensions();
    const state: Codec = {
      schema: getSchema(extensions),
      manager: new MarkdownManager({ extensions }),
      escaping: null,
      letters: null,
    };
    overrideEncoder(state);
    codec = state;
  }
  return codec;
};

/**
 * Upstream entity-encodes every `&`, `<` and `>` in text, so "Tibetan &
 * Sanskrit" can never round-trip. This replaces that private method on our
 * instance (`markdown-codec.spec.ts` fails if it disappears) with an encoder
 * that, by default, escapes only what always changes meaning: `<`, an `&`
 * that starts an entity, and `>` that starts a line or ends `\<…` or `--`.
 * `serializeMarkdown`
 * escapes fully the text that needs it (`state.escaping`).
 */
const overrideEncoder = (state: Codec) => {
  const target = state.manager as unknown as EncoderTarget;
  if (typeof target.encodeTextForMarkdown !== 'function' || !target.codeTypes) {
    return;
  }
  const codeTypes = target.codeTypes;
  target.encodeTextForMarkdown = (text, node, parent) => {
    const inCode =
      (parent?.type !== undefined && codeTypes.has(parent.type)) ||
      (node.marks ?? []).some((mark) => codeTypes.has(mark.type));
    if (inCode) {
      return text;
    }
    const { escaping, letters } = state;
    const all = escaping === 'all' || (escaping?.has(node) ?? false);
    const markers = letters === 'all' || (letters?.has(node) ?? false);
    return encodeText(
      all ? escapeMarkup(text, parent?.content?.[0] === node, markers) : text,
    );
  };
};

/** Internal: the private upstream members the encoder override relies on. */
export type EncoderTarget = {
  encodeTextForMarkdown?: (
    text: string,
    node: JSONContent,
    parent?: JSONContent,
  ) => string;
  codeTypes?: Set<string>;
};

/** Backslash-escapes whatever in `text` could read as markdown syntax. */
const escapeMarkup = (text: string, first: boolean, letters: boolean) =>
  text
    // A backslash before punctuation, a line break or the next node.
    .replace(/\\(?=[!-/:-@[-`{-~]|\n|$)/g, '\\\\')
    .replace(/[*_`[\]~|>@]/g, '\\$&')
    // A heading's closing sequence.
    .replace(/(^|[ \t])#(?=#*[ \t]*(\n|$))/g, '$1\\#')
    .replace(/(^|\n)([ \t]*)([#+=-])/g, '$1$2\\$3')
    .replace(/(^|\n)([ \t]*\d+)([.)])/g, '$1$2\\$3')
    // Upstream also starts an ordered list at a letter or roman marker
    // followed by whitespace (`a) x`, `iv. x`, `B. x`).
    .replace(
      letters ? /(^|\n)([^\S\n]*)([a-z]+|[A-Z]+)([.)])(?=[^\S\n]|$)/g : /(?!)/,
      (match, start: string, indent: string, marker: string, delimiter) =>
        detectMarkerType(marker)
          ? `${start}${indent}${marker}\\${delimiter}`
          : match,
    )
    // A number after a paragraph's first character (`A1. Scope`), which older
    // upstream versions read as a list. Kept so their sources keep their
    // bytes. Only the first text node of a block.
    .replace(first ? /^([^\n])(\s*\d+)\.(?=\s|$)/ : /(?!)/, '$1$2\\.')
    // `!` before a link would make it an image.
    .replace(/!$/, '\\!')
    // GFM autolink literals: `scheme://`, `www.` and (above) `@`.
    .replace(/:(?=\/\/)/g, '\\:')
    .replace(/(^|[^\w])www\./g, '$1www\\.');

const encodeText = (text: string) =>
  text
    .replace(/&(?=#?\w+;)/g, '&amp;')
    // Backslashes rather than entities, as sources Prettier formats keep
    // them; a `<` before whitespace opens nothing.
    .replace(/<([^<>\n]*?)\\?>/g, '\\<$1\\>')
    .replace(/(?<!\\)<(?=\S)/g, '\\<')
    .replace(/-->/g, '--\\>')
    .replace(/(^|\n)>/g, '$1&gt;');

/**
 * Parse markdown into a document of the markdown subset's schema. Throws if
 * the parser produces something the schema cannot hold, e.g. an image.
 */
export const parseMarkdown = (markdown: string): JSONContent => {
  const { manager, schema } = getCodec();
  const json = manager.parse(markdown);
  if (!json.content?.length) {
    json.content = [{ type: 'paragraph' }];
  }
  const node = PMNode.fromJSON(schema, json);
  node.check();
  return node.toJSON();
};

/** A text node's marks other than code, as a comparable key. */
const otherMarks = (node: JSONContent) =>
  JSON.stringify((node.marks ?? []).filter((mark) => mark.type !== 'code'));

const isCode = (node?: JSONContent) =>
  node?.marks?.some((mark) => mark.type === 'code') ?? false;

/**
 * Stand-ins for whitespace at the edge of a code run, one private-use
 * character for each whitespace character, none of them in `doc`. Upstream
 * moves edge whitespace out of a code span; a stand-in keeps it inside, at
 * the same width, and `restore` puts the whitespace back.
 */
const whitespaceGuards = (doc: JSONContent) => {
  const json = JSON.stringify(doc);
  const guards = new Map<string, string>();
  let next = 0xe000;
  const guard = (space: string) => {
    let stand = guards.get(space);
    if (!stand) {
      while (json.includes(String.fromCharCode(next))) {
        next += 1;
      }
      stand = String.fromCharCode(next++);
      guards.set(space, stand);
    }
    return stand;
  };
  const restore = (markdown: string) =>
    [...guards].reduce(
      (text, [space, stand]) => text.split(stand).join(space),
      markdown,
    );
  return { guard, restore };
};

type Guard = (space: string) => string;

/**
 * A code run's text, with the whitespace at a split guarded. A run that would
 * then start and end with a space is padded with one more on each side,
 * which markdown strips, unless upstream pads it: it pads every run of a
 * code span that starts or ends with a backtick.
 */
const guardedRunText = (
  text: string,
  start: boolean,
  end: boolean,
  span: string,
  guard: Guard,
) => {
  const padded =
    start &&
    end &&
    text.startsWith(' ') &&
    text.endsWith(' ') &&
    /[^ ]/.test(text) &&
    !span.startsWith('`') &&
    !span.endsWith('`');
  const run = padded ? ` ${text} ` : text;
  return run
    .replace(start ? /^\s/ : /(?!)/, guard)
    .replace(end ? /\s$/ : /(?!)/, guard);
};

/**
 * Splits inline code into one run per set of other marks: upstream keeps a
 * code span open across a bold or italic boundary, writing the delimiters
 * inside the backticks, and a distinct `run` on each code mark makes it
 * close the span and open another instead.
 */
const withCodeRuns = (node: JSONContent, guard: Guard): JSONContent => {
  const children = node.content;
  if (!children) {
    return node;
  }
  const splits = children.map(
    (child, i) =>
      i > 0 &&
      isCode(child) &&
      isCode(children[i - 1]) &&
      otherMarks(child) !== otherMarks(children[i - 1]),
  );
  // Each code node's whole span: the code text of its consecutive siblings.
  const spans = children.map((child) =>
    isCode(child) ? (child.text ?? '') : null,
  );
  for (let i = 1; i < spans.length; i += 1) {
    if (spans[i] !== null && spans[i - 1] !== null) {
      spans[i] = `${spans[i - 1]}${spans[i]}`;
    }
  }
  for (let i = spans.length - 2; i >= 0; i -= 1) {
    if (spans[i] !== null && spans[i + 1] !== null) {
      spans[i] = spans[i + 1];
    }
  }
  let run = 0;
  const content = children.map((child, i) => {
    if (!isCode(child)) {
      return withCodeRuns(child, guard);
    }
    run += splits[i] ? 1 : 0;
    return {
      ...child,
      text: guardedRunText(
        child.text ?? '',
        splits[i],
        splits[i + 1],
        spans[i] ?? '',
        guard,
      ),
      marks: child.marks?.map((mark) =>
        mark.type === 'code'
          ? { ...mark, attrs: { ...mark.attrs, run } }
          : mark,
      ),
    };
  });
  return { ...node, content };
};

const render = (
  doc: JSONContent,
  escaping: Escaping,
  letters: Escaping = null,
) => {
  const state = getCodec();
  state.escaping = escaping;
  state.letters = letters;
  const { guard, restore } = whitespaceGuards(doc);
  try {
    return restore(state.manager.serialize(withCodeRuns(doc, guard))).replace(
      /\n+$/,
      '',
    );
  } finally {
    state.escaping = null;
    state.letters = null;
  }
};

// Trailing empty paragraphs are not written, so they do not count.
const withoutTrailingEmpty = (doc: JSONContent): JSONContent => {
  const content = [...(doc.content ?? [])];
  const isEmpty = (node?: JSONContent) =>
    node?.type === 'paragraph' && !node.content?.length;
  while (content.length > 1 && isEmpty(content.at(-1))) {
    content.pop();
  }
  return { ...doc, content };
};

/** Text as markdown shows it: a run of spaces and tabs as one, none by a newline. */
const shownText = (text: string) =>
  text.replace(/[ \t]*\n[ \t]*/g, '\n').replace(/[ \t]+/g, ' ');

const LISTS = new Set(['bulletList', 'orderedList', 'taskList']);

/**
 * `node` as its markdown loads back, for comparing: text whitespace as shown,
 * none at a paragraph's edges; each table cell aligned as its column, since
 * markdown aligns columns; and no blank line after a list's last item.
 */
const asReloaded = (node: JSONContent): JSONContent => {
  if (node.type === 'text') {
    return isCode(node) ? node : { ...node, text: shownText(node.text ?? '') };
  }
  if (!node.content || node.type === 'codeBlock') {
    return node;
  }
  let content = node.content.map(asReloaded);
  if (node.type === 'paragraph' || node.type === 'heading') {
    const last = content.length - 1;
    content = content
      .map((child, i) =>
        child.type !== 'text' || isCode(child)
          ? child
          : {
              ...child,
              text: (child.text ?? '')
                .replace(i === 0 ? /^ +/ : /(?!)/, '')
                .replace(i === last ? / +$/ : /(?!)/, ''),
            },
      )
      .filter((child) => child.type !== 'text' || child.text);
  }
  if (node.type === 'table') {
    const header = content[0]?.content ?? [];
    content = content.map((row) => ({
      ...row,
      content: row.content?.map((cell, i) => ({
        ...cell,
        attrs: { ...cell.attrs, align: header[i]?.attrs?.['align'] ?? null },
      })),
    }));
  }
  // Only a last item of one block: a blank within an item is its own.
  const last = content[content.length - 1];
  if (LISTS.has(node.type ?? '') && last?.content?.length === 1) {
    content[content.length - 1] = {
      ...last,
      attrs: { ...last.attrs, spaced: false },
    };
  }
  return { ...node, content };
};

/**
 * True when `markdown`, exactly as it would be written, parses back to `doc`,
 * as far as markdown can tell (`asReloaded`). Trailing empty paragraphs count
 * on neither side. Never throws: markdown that cannot be parsed back is not
 * exact.
 */
const parsesBackTo = (markdown: string, doc: JSONContent) => {
  const { schema } = getCodec();
  const reloaded = (node: JSONContent) =>
    PMNode.fromJSON(schema, asReloaded(withoutTrailingEmpty(node)));
  try {
    return reloaded(parseMarkdown(markdown)).eq(reloaded(doc));
  } catch {
    return false;
  }
};

const addTextNodes = (node: JSONContent, into: Set<JSONContent>) => {
  if (node.type === 'text') {
    into.add(node);
  }
  node.content?.forEach((child) => addTextNodes(child, into));
};

/**
 * The text nodes of the top-level blocks that do not round-trip alone, and of
 * those, the ones whose block still does not with its text escaped, so needs
 * its letter and roman markers escaped too. Each block is checked followed by
 * a newline, as every block but the last is.
 */
const textNeedingEscapes = (doc: JSONContent) => {
  const nodes = new Set<JSONContent>();
  const letters = new Set<JSONContent>();
  const exactAlone = (alone: JSONContent, escaping: Escaping) =>
    parsesBackTo(`${render(alone, escaping)}\n`, alone);
  for (const block of doc.content ?? []) {
    const alone = { ...doc, content: [block] };
    if (exactAlone(alone, null)) {
      continue;
    }
    const text = new Set<JSONContent>();
    addTextNodes(block, text);
    text.forEach((node) => nodes.add(node));
    if (!exactAlone(alone, text)) {
      text.forEach((node) => letters.add(node));
    }
  }
  return { nodes, letters };
};

/** A serialized document, and whether it parses back to the same one. */
export type SerializedMarkdown = {
  markdown: string;
  /**
   * True when `markdown` parses back to the serialized document. When false,
   * saving it would change the document on reload: do not save it.
   */
  exact: boolean;
};

/**
 * Serialize a markdown-subset document to markdown. Text is escaped only as
 * far as it must be for the markdown to parse back to the same document:
 * first not at all, then in the top-level blocks that need it, then
 * everywhere, and only then also escaping letter and roman list markers. Some
 * documents have no exact markdown, e.g. an empty blockquote or a link whose
 * address has a space; for those `exact` is false.
 */
export const serializeMarkdown = (doc: JSONContent): SerializedMarkdown => {
  // Not written, so an Enter at the end changes nothing.
  const written = withoutTrailingEmpty(doc);
  // Exactness is a property of the bytes written, so it is checked on them:
  // an end-of-file newline can change how the last block parses.
  const write = (
    escaping: Escaping,
    letters: Escaping = null,
  ): SerializedMarkdown => {
    const markdown = `${render(written, escaping, letters)}\n`;
    return { markdown, exact: parsesBackTo(markdown, written) };
  };
  let result = write(null);
  if (result.exact) {
    return result;
  }
  const blocks = textNeedingEscapes(written);
  if (blocks.nodes.size) {
    result = write(blocks.nodes);
  }
  // Letter markers last, so what was exact before keeps its bytes, and first
  // only in the blocks that need them.
  const stages: [Escaping, Escaping][] = [
    ['all', null],
    ...(blocks.letters.size
      ? ([
          [blocks.nodes, blocks.letters],
          ['all', blocks.letters],
        ] as [Escaping, Escaping][])
      : []),
    ['all', 'all'],
  ];
  for (const [escaping, letters] of stages) {
    if (result.exact) {
      break;
    }
    const next = write(escaping, letters);
    if (next.exact) {
      result = next;
    }
  }
  return result;
};

/**
 * `doc` as it is saved: serialized, then formatted by Prettier. `exact` is
 * false when that markdown would load back as a different document.
 */
export const saveMarkdown = async (
  doc: JSONContent,
): Promise<SerializedMarkdown> => {
  const written = withoutTrailingEmpty(doc);
  // Written as it reloads, so no paragraph starts with spaces that could
  // read as code.
  const shown = asReloaded(written);
  const save = async (serialized: string) => {
    // Upstream indents the blank lines within a nested list, which
    // Prettier's reader then does not take for blank.
    const markdown = await formatMarkdown(serialized.replace(/^[ \t]+$/gm, ''));
    return { markdown, exact: parsesBackTo(markdown, written) };
  };
  const saved = await save(serializeMarkdown(shown).markdown);
  if (saved.exact) {
    return saved;
  }
  // Prettier reads emphasis in text the serializer could leave unescaped
  // (`2 * 3 * 4`), so try it escaped throughout.
  const escaped = await save(`${render(shown, 'all', 'all')}\n`);
  return escaped.exact ? escaped : saved;
};

/** Why a source cannot be edited richly. */
export type MarkdownFallbackReason =
  | 'line-endings'
  | 'unsupported'
  | 'not-identical';

/** Whether a source can be edited richly, and if so, its document. */
export type MarkdownRoundTrip =
  | {
      /**
       * The document saves as Prettier formats the source, and that
       * formatting loads as the same document.
       */
      ok: true;
      /** What saving the unedited document writes. */
      serialized: string;
      /** The parsed document, to load into an editor. */
      doc: JSONContent;
    }
  | {
      ok: false;
      reason: MarkdownFallbackReason;
      /** What saving the parsed document would write, or `null` if unparsed. */
      serialized: string | null;
      /** The parsed document, or `null` when it could not be parsed. */
      doc: JSONContent | null;
    };

/**
 * Whether `source` can be edited richly: its document must save as Prettier
 * formats the source, and load back from that unchanged, so a save changes
 * the source no more than Prettier would. A byte order mark or a carriage
 * return rules it out. Never rejects: a source the subset cannot hold is
 * `unsupported`.
 */
export const checkMarkdownRoundTrip = async (
  source: string,
): Promise<MarkdownRoundTrip> => {
  if (/^\uFEFF|\r/.test(source)) {
    return { ok: false, reason: 'line-endings', serialized: null, doc: null };
  }
  let doc: JSONContent;
  try {
    doc = parseMarkdown(source);
  } catch {
    return { ok: false, reason: 'unsupported', serialized: null, doc: null };
  }
  let saved: SerializedMarkdown;
  let formatted: string;
  try {
    [saved, formatted] = await Promise.all([
      saveMarkdown(doc),
      formatMarkdown(source),
    ]);
  } catch {
    // Prettier failed to load: nothing can be saved in its form.
    return { ok: false, reason: 'unsupported', serialized: null, doc };
  }
  return saved.exact && saved.markdown === formatted
    ? { ok: true, serialized: saved.markdown, doc }
    : { ok: false, reason: 'not-identical', serialized: saved.markdown, doc };
};

/**
 * The save gate: true only when `serialized` differs from the loaded source,
 * byte for byte. Never write when this is false.
 */
export const hasMarkdownChanges = (
  serialized: string,
  source: string,
): boolean => serialized !== source;
