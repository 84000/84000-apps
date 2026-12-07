import {
  Extension,
  type Extensions,
  type JSONContent,
  type Node as TiptapNode,
  type NodeConfig,
} from '@tiptap/core';
import {
  DOMParser,
  type Mark,
  type ParseOptions,
  type ResolvedPos,
} from '@tiptap/pm/model';
import {
  type EditorState,
  Plugin,
  PluginKey,
  type Transaction,
} from '@tiptap/pm/state';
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

const isCode = (mark: Mark) => mark.type.spec.code === true;

/**
 * True when a paste would land in a code block or inline code: judged by the
 * marks the pasted text would take, not by code the paste replaces.
 */
const inCode = ({ selection, storedMarks }: EditorState) => {
  const { $from, $to, empty } = selection;
  if ($from.parent.type.spec.code || $to.parent.type.spec.code) {
    return true;
  }
  const marks = empty
    ? (storedMarks ?? $from.marks())
    : ($from.marksAcross($to) ?? []);
  return marks.some(isCode);
};

/**
 * The whitespace that starts the text node at `$pos`, outside code. A pasted
 * list leaves it at the start of the paragraph after the list, where markdown
 * cannot keep it, so that paragraph could not be saved.
 */
const leadingSpace = ($pos: ResolvedPos) => {
  if ($pos.parent.type.spec.code) {
    return '';
  }
  const { node, offset } = $pos.parent.childAfter($pos.parentOffset);
  const text = node?.isText ? (node.text ?? '') : '';
  return /^\s+/.exec(text.slice($pos.parentOffset - offset))?.[0] ?? '';
};

/**
 * Upstream's plain-text list paste, except into code, and without leaving the
 * paragraph after the list starting with whitespace. The list's `type` is
 * repeated as `data-list-type` for its marker style: CSS matches a `type`
 * value regardless of case, so it cannot tell `a` from `A`.
 */
const policyOrderedList: Partial<NodeConfig> = {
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
          handlePaste: (view, event, slice) => {
            if (inCode(view.state)) {
              return false;
            }
            const { $to } = view.state.selection;
            const space = leadingSpace($to);
            // Drops that whitespace only where the text after the selection
            // starts a paragraph of its own once the list is in.
            const trim = (tr: Transaction) => {
              const at = tr.mapping.map($to.pos, 1);
              const $at = tr.doc.resolve(at);
              return $at.parentOffset === 0 && leadingSpace($at) === space
                ? tr.delete(at, at + space.length)
                : tr;
            };
            const trimming: typeof view = Object.create(view, {
              dispatch: { value: (tr: Transaction) => view.dispatch(trim(tr)) },
            });
            return handlePaste.call(
              plugin,
              space ? trimming : view,
              event,
              slice,
            );
          },
        },
      });
    });
  },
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

/** A short placeholder that does not occur in `text`. */
const placeholderFor = (text: string) => {
  let n = 0;
  while (text.includes(`\uE000${n}\uE001`)) {
    n += 1;
  }
  return `\uE000${n}\uE001`;
};

/**
 * Upstream lines up an ordered item's later blocks with its marker. A
 * paragraph indented that far does not parse back the same, so paragraphs
 * keep the two-space indent sources were written with.
 */
const policyListItem: Partial<NodeConfig> = {
  renderMarkdown(node, h, ctx) {
    const render = this.parent;
    if (!render || ctx?.parentType !== 'orderedList') {
      return render?.(node, h, ctx) ?? '';
    }
    const placeholder = placeholderFor(JSON.stringify(node));
    const paragraphs: string[] = [];
    const renderChild = (child: JSONContent, index: number) => {
      const rendered =
        h.renderChild?.(child, index) ?? h.renderChildren([child]);
      return child.type === 'paragraph'
        ? `${placeholder}${paragraphs.push(rendered) - 1}${placeholder}`
        : rendered;
    };
    return render(node, { ...h, renderChild }, ctx).replace(
      new RegExp(`^[ \\t]*${placeholder}(\\d+)${placeholder}$`, 'gm'),
      (_, index: string) =>
        paragraphs[Number(index)]
          .split('\n')
          .map((line) => h.indent(line))
          .join('\n'),
    );
  },
};

const POLICY_NODES: Record<string, Partial<NodeConfig>> = {
  orderedList: policyOrderedList,
  listItem: policyListItem,
};

/** StarterKit with the policy editor's ordered list and list item. */
const PolicyStarterKit = StarterKit.extend<StarterKitOptions>({
  addExtensions() {
    return (this.parent?.() ?? []).map((extension) => {
      const policy = POLICY_NODES[extension.name];
      return policy ? (extension as TiptapNode).extend(policy) : extension;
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
