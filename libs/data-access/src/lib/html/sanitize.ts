import sanitize from 'sanitize-html';

/**
 * What one field is allowed to hold.
 *
 * Per field rather than one global set: a comment is a few sentences of prose,
 * while a glossary definition carries markup inherited from TEI. Widening one
 * should not widen the others.
 */
export interface HtmlAllowlist {
  /** Element names kept. Anything else is unwrapped, keeping its text. */
  tags: string[];
  /** Attributes kept, by tag name. Anything else is dropped. */
  attributes: Record<string, string[]>;
  /**
   * Reads `<a/>` as an empty element, as XML does. Without it, HTML parsing
   * opens the element and wraps the text that follows it.
   */
  selfClosing?: boolean;
  /** Attributes beyond the usual (`href`, `src`, ...) that hold a URL, so are scheme-checked. */
  urlAttributes?: string[];
  /**
   * Rules a tag and attribute list cannot express: ones that read an element's
   * attributes together, or what it sits in. Called once per sanitize, so the
   * filter it returns may keep state across one fragment. What the filter keeps
   * still passes through `tags` and `attributes`.
   */
  elements?: () => ElementFilter;
  /** Attributes written bare (`<div hidden>`) when kept with no value. */
  booleanAttributes?: string[];
}

/**
 * What to do with one element.
 *
 * `keep` writes it, with `attributes` in place of the ones it was written with
 * when given; `empty` writes it with nothing inside. `unwrap` drops the element
 * and keeps what it holds, as for a tag the allowlist does not name.
 */
export type ElementDecision =
  | { action: 'keep'; attributes?: Record<string, string>; empty?: boolean }
  | { action: 'unwrap' };

/** Decides per element, in document order, as the fragment is parsed. */
export interface ElementFilter {
  /** An element opens. Every element is reported, kept or not. */
  open(tag: string, attributes: Record<string, string>): ElementDecision;
  /** The element opened most recently, and not yet closed, closes. */
  close(): void;
  /**
   * A first pass over the same elements in the same order, before any
   * decision, for a rule that depends on what an element holds.
   */
  survey?: Pick<ElementFilter, 'close'> & {
    open(tag: string, attributes: Record<string, string>): void;
  };
}

/** Elements whose content is code rather than prose, so goes with them. */
const NON_TEXT_TAGS = ['script', 'style', 'textarea', 'option', 'noscript'];

/**
 * Runs an `ElementFilter` through sanitize-html's hooks.
 *
 * The open and close hooks see every element, so the filter's view of nesting
 * follows the parser's. `transformTags` applies a kept element's attributes and
 * `textFilter` mutes text inside an element kept empty.
 *
 * An element is unwrapped by answering no when sanitize-html asks
 * `allowedTags.indexOf(tag)`, which it does just after `onOpenTag` reports that
 * element. It then takes the path of a tag the allowlist does not name, which
 * keeps the content at no cost. `exclusiveFilter` would rewrite the whole output
 * per unwrap, and renaming the tag leaves its name behind for a later element
 * at the same depth.
 */
const elementFilterOptions = (
  factory: (() => ElementFilter) | undefined,
  html: string,
  options: sanitize.IOptions,
): sanitize.IOptions => {
  if (!factory) return {};

  const filter = factory();
  if (filter.survey) {
    // The same options parse the same events; only the hooks differ.
    sanitize(html, {
      ...options,
      onOpenTag: filter.survey.open,
      onCloseTag: filter.survey.close,
    });
  }

  const tags = options.allowedTags || [];
  type Entry = { tag: string; decision: ElementDecision; inEmpty: boolean };
  // Per open element, innermost last. `inEmpty`: inside an element kept empty.
  const open: Entry[] = [];
  const current = () => open[open.length - 1];
  const muted = (entry = current()) =>
    !!entry &&
    (entry.inEmpty ||
      (entry.decision.action === 'keep' && !!entry.decision.empty));
  const dropped = (entry: Entry) =>
    entry.inEmpty || entry.decision.action === 'unwrap';
  // Read at an element's open for that element, so `current()` is the one asked
  // about. Asked about another tag, it answers as the plain list would.
  const allowedTags = {
    indexOf: (tag: string) => {
      const index = tags.indexOf(tag);
      const entry = current();
      if (index < 0 || entry?.tag !== tag) return index;
      return dropped(entry) ? -1 : index;
    },
  } as unknown as string[];

  return {
    allowedTags,
    onOpenTag: (tag, attributes) => {
      const inEmpty = muted();
      open.push({ tag, decision: filter.open(tag, attributes), inEmpty });
    },
    onCloseTag: () => {
      if (open.pop()) filter.close();
    },
    textFilter: (text) => (muted() ? '' : text),
    transformTags: {
      '*': (tag, attributes) => {
        const entry = current();
        if (!entry || dropped(entry) || entry.decision.action !== 'keep') {
          return { tagName: tag, attribs: entry ? {} : attributes };
        }
        return {
          tagName: tag,
          attribs: entry.decision.attributes ?? attributes,
        };
      },
    },
  };
};

/** Attributes the editor's inline marks carry. */
const MARK_ATTRIBUTES = ['data-type', 'data-text-style', 'data-lang', 'uuid'];

/** Attributes the editor's internal links and mentions carry. */
const ENTITY_LINK_ATTRIBUTES = [
  'entity',
  'entity-type',
  'data-toh',
  'data-same-work',
  'data-subtype',
  'data-link-toh',
];

/**
 * What a bibliography entry may hold: the editor's inline set.
 *
 * Paragraphs and line breaks, emphasis, underline, sub/superscript, small
 * caps, foreign text, links, internal links, mentions, glossary instances
 * and comment marks, each with the attributes the editor writes for it. A
 * mention carries its whole annotation in `data-items`, which its parse rule
 * reads back.
 */
export const BIBLIOGRAPHY_ALLOWLIST: HtmlAllowlist = {
  tags: ['p', 'br', 'strong', 'em', 'u', 'sub', 'sup', 'sm', 'span', 'a'],
  attributes: {
    strong: MARK_ATTRIBUTES,
    em: MARK_ATTRIBUTES,
    u: MARK_ATTRIBUTES,
    sub: MARK_ATTRIBUTES,
    sup: MARK_ATTRIBUTES,
    sm: ['class', ...MARK_ATTRIBUTES],
    span: [
      'class',
      'type',
      'data-type',
      'uuid',
      'lang',
      'textstyle',
      'data-text-style',
      'comment',
      'authority',
      'glossary',
      'data-items',
      'data-style',
      ...ENTITY_LINK_ATTRIBUTES,
    ],
    a: [
      'href',
      'target',
      'rel',
      'class',
      'type',
      'uuid',
      'lang',
      'data-style',
      'data-highlight-start',
      'data-highlight-end',
      ...ENTITY_LINK_ATTRIBUTES,
    ],
  },
};

/** Attributes per tag in glossary definitions converted from TEI. */
const TEI_DEFINITION_ATTRIBUTES: Record<string, string[]> = {
  p: ['class'],
  span: [
    'class',
    'lang',
    'type',
    'data-glossary-id',
    'data-ref',
    'data-href',
    'data-inst',
  ],
  em: ['class'],
  cite: ['class', 'lang', 'xml:lang'],
  a: ['href', 'target', 'title', 'data-pointer-type', 'data-pointer-target'],
  note: ['type', 'rend'],
  div: ['type', 'place'],
  foreign: ['xml:lang', 'type'],
  'tei:foreign': ['xml:lang', 'type'],
  hi: ['rend'],
  ref: ['target', 'rend', 'inst'],
  ptr: ['target'],
  term: ['rend', 'ref'],
  title: ['xml:lang'],
  sup: [],
  emph: [],
  distinct: [],
};

const mergeAttributes = (
  ...sets: Record<string, string[]>[]
): Record<string, string[]> => {
  const merged: Record<string, string[]> = {};
  for (const set of sets) {
    for (const [tag, attributes] of Object.entries(set)) {
      merged[tag] = [...new Set([...(merged[tag] ?? []), ...attributes])];
    }
  }
  return merged;
};

/**
 * What a glossary definition may hold: the markup converted from TEI that
 * definitions carry today, and the editor's inline set.
 */
export const GLOSSARY_DEFINITION_ALLOWLIST: HtmlAllowlist = {
  tags: [
    ...new Set([
      ...BIBLIOGRAPHY_ALLOWLIST.tags,
      ...Object.keys(TEI_DEFINITION_ATTRIBUTES),
    ]),
  ],
  attributes: mergeAttributes(
    BIBLIOGRAPHY_ALLOWLIST.attributes,
    TEI_DEFINITION_ATTRIBUTES,
  ),
  selfClosing: true,
  urlAttributes: ['target', 'data-href', 'data-pointer-target'],
};

/**
 * Reduces an HTML fragment to what its field allows.
 *
 * Runs on the way in rather than on the way out, so a stored value is already
 * safe and every reader can render it without deciding for itself. That
 * matters here because the readers are not all the same program: the studio
 * renders a comment, and the MCP server reads the same rows.
 *
 * Disallowed elements are unwrapped rather than deleted, so removing markup
 * never silently removes what someone wrote. `script` and `style` are the
 * exception — their content is not prose.
 *
 * The result is trimmed unless `trim` is false, for a field whose stored
 * whitespace must survive an edit.
 */
export const sanitizeHtml = ({
  html,
  allowlist,
  trim = true,
}: {
  html: string;
  allowlist: HtmlAllowlist;
  trim?: boolean;
}): string => {
  const options: sanitize.IOptions = {
    allowedTags: allowlist.tags,
    allowedAttributes: allowlist.attributes,
    // The default drops these entirely, which is what we want: their content
    // is code, not text a person meant to write.
    nonTextTags: NON_TEXT_TAGS,
    disallowedTagsMode: 'discard',
    parser: { recognizeSelfClosing: allowlist.selfClosing ?? false },
    allowedSchemesAppliedToAttributes: [
      ...sanitize.defaults.allowedSchemesAppliedToAttributes,
      ...(allowlist.urlAttributes ?? []),
    ],
    ...(allowlist.booleanAttributes
      ? {
          nonBooleanAttributes: sanitize.defaults.nonBooleanAttributes.filter(
            (attribute) => !allowlist.booleanAttributes?.includes(attribute),
          ),
        }
      : {}),
  };
  const clean = sanitize(html, {
    ...options,
    ...elementFilterOptions(allowlist.elements, html, options),
  });
  return trim ? clean.trim() : clean;
};

/**
 * Whether a fragment says anything, once the markup is taken away.
 *
 * `<p></p>` is empty, and so is what is left of a fragment that held nothing
 * but disallowed markup — which is how a body that sanitizes away is refused
 * rather than stored blank.
 */
export const htmlHasText = (html: string): boolean =>
  sanitize(html, { allowedTags: [], allowedAttributes: {} }).trim().length > 0;
