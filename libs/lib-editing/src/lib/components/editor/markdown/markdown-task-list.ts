import { InputRule, type MarkdownTokenizer } from '@tiptap/core';
import { inputRegex, TaskItem, TaskList } from '@tiptap/extension-list';

const ITEM = /^\s*[-+*]\s+\[[ xX]\]\s/;

const indentOf = (line: string) => line.length - line.trimStart().length;

const upstreamTokenizer = TaskList.config
  .markdownTokenizer as MarkdownTokenizer;

/**
 * Upstream's ordered list hands an item's nested blocks to the block lexer
 * with the first line's indent trimmed and every later line one column too
 * deep (it dedents by the marker without its `.`). Upstream's task list reads
 * any deeper item as nested, so a task list under a numbered item would nest
 * each item in the one before. An item one column deeper than the first is a
 * sibling, as in CommonMark, so in that case the later lines lose the extra
 * column. `raw` is mapped back to the source's own lines.
 */
const tokenize: MarkdownTokenizer['tokenize'] = (src, tokens, lexer) => {
  const lines = src.split('\n');
  const base = indentOf(lines[0]);
  const shifted = lines
    .slice(1)
    .some((line) => ITEM.test(line) && indentOf(line) === base + 1);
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
  const count = token.raw.split('\n').length;
  return {
    ...token,
    raw: lines.slice(0, count).join('\n').slice(0, src.length),
  };
};

/** Task lists, read from markdown with the repair above. */
export const MarkdownTaskList = TaskList.extend({
  markdownTokenizer: { ...upstreamTokenizer, tokenize },
});

/**
 * Task items that can hold nested lists, and that `[ ] ` or `[x] ` typed at
 * the start of a bullet turns its list into a task list, as `- [ ] ` does in
 * markdown. Upstream's own rule only wraps a paragraph outside a list.
 */
export const MarkdownTaskItem = TaskItem.extend({
  addInputRules() {
    const bullet = new InputRule({
      find: inputRegex,
      handler: ({ state, range, match, chain }) => {
        const $from = state.doc.resolve(range.from);
        const inBullet =
          $from.depth >= 2 &&
          $from.node(-1).type.name === 'listItem' &&
          $from.node(-2).type.name === 'bulletList' &&
          $from.index(-1) === 0;
        if (!inBullet) {
          return null;
        }
        chain()
          .deleteRange(range)
          .toggleTaskList()
          .updateAttributes(this.name, { checked: match[2] === 'x' })
          .run();
      },
    });
    return [...(this.parent?.() ?? []), bullet];
  },
}).configure({ nested: true });
