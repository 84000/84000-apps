import {
  InputRule,
  wrappingInputRule,
  type MarkdownTokenizer,
} from '@tiptap/core';
import { TaskItem, TaskList } from '@tiptap/extension-list';
import type { Node as PMNode, ResolvedPos } from '@tiptap/pm/model';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import type { EditorView } from '@tiptap/pm/view';

const ITEM = /^\s*[-+*]\s+\[[ xX]\]\s/;

/** `[ ] ` or `[x] ` typed at the start of a block: only markers markdown reads. */
const TYPED_MARKER = /^\s*\[([ xX])\]\s$/;

const indentOf = (line: string) => line.length - line.trimStart().length;

const upstreamTokenizer = TaskList.config
  .markdownTokenizer as MarkdownTokenizer;

/** The lines after the first that can belong to a list starting at `base`. */
const listLines = (lines: string[], base: number) => {
  const end = lines.findIndex(
    (line, i) =>
      i > 0 && line.trim() !== '' && indentOf(line) <= base && !ITEM.test(line),
  );
  return lines.slice(1, end === -1 ? undefined : end);
};

/**
 * Upstream's ordered list hands an item's nested blocks to the block lexer
 * with the first line's indent trimmed and every later line one column too
 * deep (it dedents by the marker without its `.`). Upstream's task list reads
 * any deeper item as nested, so a task list under a numbered item would nest
 * each item in the one before. An item one column deeper than the first is a
 * sibling, as in CommonMark, so in that case the list's later lines lose the
 * extra column. `raw` is mapped back to the source's own lines.
 */
const tokenize: MarkdownTokenizer['tokenize'] = (src, tokens, lexer) => {
  const lines = src.split('\n');
  const base = indentOf(lines[0]);
  const shifted = listLines(lines, base).some(
    (line) => ITEM.test(line) && indentOf(line) === base + 1,
  );
  if (!shifted) {
    return upstreamTokenizer.tokenize(src, tokens, lexer);
  }
  const repaired = [
    lines[0],
    ...lines
      .slice(1)
      .map((line) => (indentOf(line) > base ? line.slice(1) : line)),
  ];
  const token = upstreamTokenizer.tokenize(repaired.join('\n'), tokens, lexer);
  if (!token?.raw) {
    return token;
  }
  // Whole lines, the last one empty when the list ends in a newline.
  const consumed = token.raw.split('\n');
  const last = consumed.length - 1;
  return {
    ...token,
    raw: [...lines.slice(0, last), consumed[last] && lines[last]].join('\n'),
  };
};

/** Every list item and task item in `doc`, in document order. */
const listItems = (doc: PMNode) => {
  const found: { node: PMNode; pos: number }[] = [];
  doc.descendants((node, pos) => {
    if (node.type.name === 'listItem' || node.type.name === 'taskItem') {
      found.push({ node, pos });
    }
  });
  return found;
};

/**
 * Task lists, read from markdown with the repair above. Turning a list that
 * holds task items into a task list keeps their checks.
 */
export const MarkdownTaskList = TaskList.extend({
  markdownTokenizer: { ...upstreamTokenizer, tokenize },
  addCommands() {
    return {
      toggleTaskList:
        () =>
        ({ tr, commands, dispatch }) => {
          const item = this.options.itemTypeName;
          if (!dispatch) {
            return commands.toggleList(this.name, item);
          }
          // Conversion rebuilds items one for one and in order.
          const before = listItems(tr.doc).map(
            ({ node }) => node.type.name === item && node.attrs['checked'],
          );
          if (!commands.toggleList(this.name, item)) {
            return false;
          }
          const after = listItems(tr.doc);
          if (after.length === before.length) {
            after.forEach(({ node, pos }, i) => {
              const lost = node.type.name === item && !node.attrs['checked'];
              if (before[i] && lost) {
                tr.setNodeMarkup(pos, undefined, {
                  ...node.attrs,
                  checked: true,
                });
              }
            });
          }
          return true;
        },
    };
  },
});

/** True when `$from` is at the start of a bullet item's first paragraph. */
const atBulletStart = ($from: ResolvedPos) =>
  $from.depth >= 2 &&
  $from.node(-1).type.name === 'listItem' &&
  $from.node(-2).type.name === 'bulletList' &&
  $from.index(-1) === 0;

/**
 * Task items that can hold nested lists. `[ ] ` or `[x] ` typed at the start
 * of a paragraph starts a task list, and at the start of a bullet turns its
 * list into one, as `- [ ] ` does in markdown. Checkboxes are disabled while
 * the editor is not editable.
 */
export const MarkdownTaskItem = TaskItem.extend({
  addInputRules() {
    const checked = (match: string[]) => match[1].toLowerCase() === 'x';
    return [
      wrappingInputRule({
        find: TYPED_MARKER,
        type: this.type,
        getAttributes: (match) => ({ checked: checked(match) }),
      }),
      new InputRule({
        find: TYPED_MARKER,
        handler: ({ state, range, match, chain }) => {
          if (!atBulletStart(state.doc.resolve(range.from))) {
            return null;
          }
          chain()
            .deleteRange(range)
            .toggleTaskList()
            .updateAttributes(this.name, { checked: checked(match) })
            .run();
        },
      }),
    ];
  },
  addProseMirrorPlugins() {
    const sync = (view: EditorView) =>
      view.dom
        .querySelectorAll<HTMLInputElement>('li[data-checked] > label > input')
        .forEach((box) => {
          box.disabled = !view.editable;
        });
    return [
      ...(this.parent?.() ?? []),
      new Plugin({
        key: new PluginKey('taskCheckboxes'),
        view: (view) => {
          sync(view);
          return { update: sync };
        },
      }),
    ];
  },
}).configure({ nested: true });
