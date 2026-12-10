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
}

/** Elements whose content is code rather than prose, so goes with them. */
const NON_TEXT_TAGS = ['script', 'style', 'textarea', 'option', 'noscript'];

/** A tag name no allowlist holds: what an unwrapped element is renamed to. */
const UNWRAPPED = 'x-unwrapped';

/**
 * Runs an `ElementFilter` through sanitize-html's hooks.
 *
 * The open and close hooks see every element, so the filter's view of nesting
 * follows the parser's; `transformTags` applies the decision for the element
 * just opened, and `textFilter` mutes text inside an element kept empty. An
 * unwrapped element is renamed to a tag nothing allows. A code element
 * (`script`, ...) is never renamed, so it still goes with its content.
 */
const elementFilterOptions = (
  factory: (() => ElementFilter) | undefined,
): sanitize.IOptions => {
  if (!factory) return {};

  const filter = factory();
  // Per open element, innermost last. `inEmpty`: inside an element kept empty.
  const open: { decision: ElementDecision; inEmpty: boolean }[] = [];
  const muted = (entry = open[open.length - 1]) =>
    !!entry &&
    (entry.inEmpty ||
      (entry.decision.action === 'keep' && !!entry.decision.empty));

  return {
    onOpenTag: (tag, attributes) => {
      const inEmpty = muted();
      open.push({ decision: filter.open(tag, attributes), inEmpty });
    },
    onCloseTag: () => {
      if (open.pop()) filter.close();
    },
    textFilter: (text) => (muted() ? '' : text),
    transformTags: {
      '*': (tag, attributes) => {
        const current = open[open.length - 1];
        if (!current || NON_TEXT_TAGS.includes(tag)) {
          return { tagName: tag, attribs: attributes };
        }
        const { decision } = current;
        if (current.inEmpty || decision.action === 'unwrap') {
          return { tagName: UNWRAPPED, attribs: {} };
        }
        return { tagName: tag, attribs: decision.attributes ?? attributes };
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
  const clean = sanitize(html, {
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
    ...elementFilterOptions(allowlist.elements),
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
