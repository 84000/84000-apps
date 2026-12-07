import { Extension, type Extensions, type JSONContent } from '@tiptap/core';
import { ListItem, OrderedList } from '@tiptap/extension-list';
import { DOMParser, type ParseOptions } from '@tiptap/pm/model';
import { type EditorState, Plugin, PluginKey } from '@tiptap/pm/state';
import StarterKit, { type StarterKitOptions } from '@tiptap/starter-kit';
import {
  renderTableToMarkdown,
  Table,
  TableCell,
  TableHeader,
  TableRow,
} from '@tiptap/extension-table';

/**
 * Tiptap's table serializer wraps its output in a newline on each side, which
 * the block joiner then turns into two blank lines around every table. Trim
 * them so a table separated by one blank line serializes the way it loaded.
 */
const MarkdownTable = Table.extend({
  renderMarkdown: (node, helpers) =>
    renderTableToMarkdown(node, helpers).replace(/^\n/, '').replace(/\n$/, ''),
});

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

/** True when the selection is in a code block or inline code. */
const inCode = ({ selection, storedMarks }: EditorState) =>
  [selection.$from, selection.$to].some(
    ($pos) =>
      $pos.parent.type.spec.code ||
      $pos.marks().some((mark) => mark.type.spec.code),
  ) || (storedMarks ?? []).some((mark) => mark.type.spec.code);

/** Upstream's plain-text list paste, except into code. */
const PolicyOrderedList = OrderedList.extend({
  addProseMirrorPlugins() {
    return (this.parent?.() ?? []).map((plugin) => {
      const handlePaste = plugin.spec.props?.handlePaste;
      if (!handlePaste) {
        return plugin;
      }
      return new Plugin({
        ...plugin.spec,
        props: {
          ...plugin.spec.props,
          handlePaste: (view, event, slice) =>
            inCode(view.state)
              ? false
              : handlePaste.call(plugin, view, event, slice),
        },
      });
    });
  },
});

const PLACEHOLDER = '';

/**
 * Upstream lines up an ordered item's later blocks with its marker. A
 * paragraph indented that far does not parse back the same, so paragraphs
 * keep the two-space indent sources were written with.
 */
const PolicyListItem = ListItem.extend({
  renderMarkdown(node, h, ctx) {
    const render = this.parent;
    if (!render || ctx?.parentType !== 'orderedList') {
      return render?.(node, h, ctx) ?? '';
    }
    const paragraphs: string[] = [];
    const renderChild = (child: JSONContent, index: number) => {
      const rendered =
        h.renderChild?.(child, index) ?? h.renderChildren([child]);
      return child.type === 'paragraph'
        ? `${PLACEHOLDER}${paragraphs.push(rendered) - 1}${PLACEHOLDER}`
        : rendered;
    };
    return render(node, { ...h, renderChild }, ctx).replace(
      new RegExp(`^[ \\t]*${PLACEHOLDER}(\\d+)${PLACEHOLDER}$`, 'gm'),
      (_, index: string) =>
        paragraphs[Number(index)]
          .split('\n')
          .map((line) => h.indent(line))
          .join('\n'),
    );
  },
});

/** StarterKit with the policy editor's ordered list and list item. */
const PolicyStarterKit = StarterKit.extend<StarterKitOptions>({
  addExtensions() {
    return (this.parent?.() ?? []).map((extension) => {
      if (extension.name === PolicyOrderedList.name) {
        return PolicyOrderedList.configure(this.options.orderedList || {});
      }
      if (extension.name === PolicyListItem.name) {
        return PolicyListItem.configure(this.options.listItem || {});
      }
      return extension;
    });
  },
});

/**
 * The markdown-safe extension subset for editing policies: stock `@tiptap/*`
 * extensions only. Nothing from the translation editor -- its extensions add
 * uuids and translation attributes that markdown has no syntax for.
 *
 * Off on purpose:
 * - `underline`: markdown has no underline syntax.
 * - `trailingNode`: it appends an empty paragraph to a document that ends in
 *   a list, table or quote as soon as an editor mounts, which would make an
 *   untouched policy read as changed.
 *
 * A change here changes which documents round-trip byte for byte: rerun the
 * markdown specs (`markdown-codec.spec.ts` and any corpus spec) and update
 * their expectations deliberately.
 */
export const createMarkdownExtensions = (): Extensions => [
  PolicyStarterKit.configure({
    underline: false,
    trailingNode: false,
    link: { openOnClick: false, autolink: false },
  }),
  MarkdownTable.configure({ resizable: false }),
  TableRow,
  TableHeader,
  TableCell,
  MarkdownEscape,
  MarkdownSoftBreaks,
];
