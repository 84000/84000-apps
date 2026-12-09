import { Extension, type Extensions, type NodeConfig } from '@tiptap/core';
import { DOMParser, type ParseOptions } from '@tiptap/pm/model';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import StarterKit from '@tiptap/starter-kit';
import Code from '@tiptap/extension-code';
import {
  Table,
  TableCell,
  TableHeader,
  TableRow,
} from '@tiptap/extension-table';
import {
  extendStarterKitNodes,
  withoutListPaste,
} from '../extensions/starter-kit-nodes';
import { MarkdownTaskItem, MarkdownTaskList } from './markdown-task-list';

/**
 * Keeps a backslash-escaped character (`\*`) as text; upstream drops it.
 * Parse-only, so it adds nothing to the schema.
 */
const MarkdownEscape = Extension.create({
  name: 'markdownEscape',
  markdownTokenName: 'escape',
  parseMarkdown: (token) => ({ type: 'text', text: token.text ?? '' }),
});

/** Asks for every newline in the parsed DOM to be kept as text. */
const keepingNewlines = (options: ParseOptions = {}): ParseOptions =>
  options.preserveWhitespace === true
    ? { ...options, preserveWhitespace: 'full' }
    : options;

/**
 * A DOM parser that keeps newlines in text where ProseMirror's default turns
 * them into hard breaks: when it re-reads the DOM after an edit, and when it
 * pastes a slice copied from a ProseMirror editor.
 */
class NewlinePreservingParser extends DOMParser {
  override parse(dom: globalThis.Node, options?: ParseOptions) {
    return super.parse(dom, keepingNewlines(options));
  }

  override parseSlice(dom: globalThis.Node, options?: ParseOptions) {
    return super.parseSlice(dom, keepingNewlines(options));
  }
}

/**
 * Keeps a source's soft line breaks, which parse as newlines in text, when a
 * paragraph is edited. ProseMirror re-reads an edited paragraph from the DOM
 * with `preserveWhitespace: true`, which turns each newline into a hard break,
 * so one keystroke would rewrite every wrap in the paragraph as `  \n`. The
 * wraps are kept rather than reflowed, so an edit changes only its own lines.
 * External HTML still collapses its newlines; a typed hard break is a `<br>`.
 */
const MarkdownSoftBreaks = Extension.create({
  name: 'markdownSoftBreaks',
  addProseMirrorPlugins() {
    const { schema } = this.editor;
    const parser = new NewlinePreservingParser(
      schema,
      DOMParser.fromSchema(schema).rules,
    );
    return [
      new Plugin({
        key: new PluginKey('markdownSoftBreaks'),
        props: { domParser: parser },
      }),
    ];
  },
});

/**
 * Without upstream's plain-text list paste, as in the translation editors. The
 * list's `type` is repeated as `data-list-type` for its marker style: CSS
 * matches a `type` value regardless of case, so it cannot tell `a` from `A`.
 */
const policyOrderedList: Partial<NodeConfig> = {
  ...withoutListPaste,
  renderHTML(props) {
    const spec = this.parent?.(props) ?? ['ol', 0];
    const type = props.node.attrs['type'];
    if (!Array.isArray(spec) || !type || type === '1') {
      return spec;
    }
    const [tag, attrs, ...content] = spec;
    return [tag, { ...attrs, 'data-list-type': type }, ...content];
  },
};

/**
 * Whether a list item holds or is followed by a blank line, which Prettier
 * keeps after it and which makes its list loose; upstream drops it.
 */
const spacedItem: Partial<NodeConfig> = {
  addAttributes() {
    return { ...this.parent?.(), spaced: { default: false, rendered: false } };
  },
  renderMarkdown(node, h, ctx) {
    const markdown = this.parent?.(node, h, ctx) ?? '';
    return node.attrs?.['spaced'] ? `${markdown}\n` : markdown;
  },
};

/**
 * Marks the spaced items of a parsed list: those whose stretch of the list's
 * source, up to the next item, has a blank line.
 */
const spacingItems: Partial<NodeConfig> = {
  parseMarkdown(token, helpers) {
    const node = this.parent?.(token, helpers) ?? [];
    const items: { raw?: string }[] = token.items ?? [];
    const raw = token.raw ?? '';
    if (Array.isArray(node) || node.content?.length !== items.length) {
      return node;
    }
    const starts = items.map((item) => raw.indexOf(item.raw ?? ''));
    const content = node.content.map((item, i) => {
      const stretch = raw.slice(
        starts[i],
        starts[i + 1] ?? raw.trimEnd().length,
      );
      return starts[i] !== -1 && /\n[ \t]*\n/.test(stretch)
        ? { ...item, attrs: { ...item.attrs, spaced: true } }
        : item;
    });
    return { ...node, content };
  },
};

/**
 * Upstream writes a hard break as two trailing spaces, which editors and
 * whitespace trimming strip; a backslash cannot be lost.
 */
const backslashBreak: Partial<NodeConfig> = {
  renderMarkdown: () => '\\\n',
};

/**
 * Inline code that can also be bold or italic, which markdown writes as
 * emphasis around the backticks. Upstream's code excludes every other mark;
 * this one still excludes the rest.
 */
const MarkdownCode = Code.extend({
  excludes: 'code link strike',
  // Upstream reads a code span's line break as a space, so a span wrapped
  // across lines would save on one. Read from its source instead, without
  // the container's indent and with CommonMark's one-space padding removed.
  parseMarkdown: (token, helpers) => {
    const fence = /^`*/.exec(token.raw ?? '')?.[0].length ?? 0;
    const text = (token.raw ?? '')
      .slice(fence, -fence || undefined)
      // A line that could start a block would end the span's paragraph
      // for CommonMark but not upstream: read it as upstream does.
      .replace(
        /\n[ \t]*(?=([<#>|=]|[-*+] |\d{1,9}[.)] |```|~~~)?)/g,
        (_, block?: string) => (block === undefined ? '\n' : ' '),
      );
    const padded = /^[ \n]/.test(text) && /[ \n]$/.test(text);
    return helpers.applyMark('code', [
      {
        type: 'text',
        text: padded && /[^ \n]/.test(text) ? text.slice(1, -1) : text,
      },
    ]);
  },
});

/** StarterKit with the policy editor's lists and hard break. */
const PolicyStarterKit = extendStarterKitNodes(StarterKit, {
  bulletList: spacingItems,
  orderedList: { ...policyOrderedList, ...spacingItems },
  listItem: spacedItem,
  hardBreak: backslashBreak,
});

/**
 * The markdown-safe extension subset for editing policies: `@tiptap/*`
 * extensions only, with the list overrides above. Nothing from the
 * translation editor -- its extensions add uuids and translation attributes
 * that markdown has no syntax for.
 *
 * Off on purpose:
 * - `underline`: markdown has no underline syntax.
 * - `trailingNode`: it appends an empty paragraph to a document that ends in
 *   a list, table or quote as soon as an editor mounts, which would make an
 *   untouched policy read as changed.
 *
 * A change here changes which documents open rich: rerun the
 * markdown specs (`markdown-codec*.spec.ts` and any corpus spec) and update
 * their expectations deliberately.
 */
export const createMarkdownExtensions = (): Extensions => [
  PolicyStarterKit.configure({
    underline: false,
    trailingNode: false,
    code: false,
    link: { openOnClick: false, autolink: false },
  }),
  MarkdownCode,
  Table.configure({ resizable: false }),
  TableRow,
  TableHeader,
  TableCell,
  MarkdownTaskList.extend(spacingItems),
  MarkdownTaskItem.extend(spacedItem),
  MarkdownEscape,
  MarkdownSoftBreaks,
];
