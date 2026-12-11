import { sanitizeHtml, type HtmlAllowlist } from './sanitize';
import {
  mentionLinkAttributes,
  storedMentionItems,
  type StoredMentionItem,
} from './mention-items';

/** The most mention items one comment may hold, across all its mentions. */
export const MAX_COMMENT_MENTIONS = 50;

/**
 * First-pass tag and attribute allowlist for comment bodies.
 *
 * `sanitize-html` strips scripts, event handlers, disallowed tags and
 * attributes, balances every tag, and escapes `<`, `>`, `&` and `"` in both
 * text and attribute values. The second pass in `sanitizeCommentHtml` then
 * restricts `span`, `a` and `div` to validated mentions and legacy blocks.
 */
const COMMENT_TAGS: HtmlAllowlist = {
  tags: ['p', 'br', 'span', 'a', 'div'],
  attributes: {
    span: ['class', 'data-type', 'data-items'],
    a: [
      'class',
      'type',
      'uuid',
      'entity',
      'entity-type',
      'href',
      'target',
      'rel',
    ],
    div: ['hidden', 'data-legacy-annotation-uuid', 'data-legacy-content'],
  },
  booleanAttributes: ['hidden'],
};

const ENTITY_MAP: Record<string, string> = {
  '&quot;': '"',
  '&#34;': '"',
  '&#x22;': '"',
  '&#39;': "'",
  '&#x27;': "'",
  '&apos;': "'",
  '&lt;': '<',
  '&gt;': '>',
  '&amp;': '&',
};

const decodeAttr = (value: string) =>
  value.replace(
    /&(?:quot|#34|#x22|#39|#x27|apos|lt|gt|amp);/gi,
    (entity) => ENTITY_MAP[entity.toLowerCase()] ?? entity,
  );

const escapeAttr = (value: string) =>
  value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');

const parseAttrs = (raw: string): Record<string, string> => {
  const attrs: Record<string, string> = {};
  for (const match of raw.matchAll(/([a-z][a-z0-9-]*)(?:="([^"]*)")?/gi)) {
    attrs[match[1].toLowerCase()] = match[2] ?? '';
  }
  return attrs;
};

const formatAttrs = (attrs: Record<string, string>): string =>
  Object.entries(attrs)
    .map(([key, value]) => `${key}="${escapeAttr(value)}"`)
    .join(' ');

type ElementNode = {
  tag: string;
  attrs: Record<string, string>;
  children: Node[];
};
type Node = string | ElementNode;

const isElement = (node: Node, tag?: string): node is ElementNode =>
  typeof node !== 'string' && (!tag || node.tag === tag);

/**
 * Parses `sanitize-html`'s output into a tree iteratively. Safe because
 * `sanitize-html` guarantees balanced tags and escapes `<` and `>` everywhere
 * outside tag delimiters.
 */
const parseSanitized = (html: string): Node[] => {
  const root: ElementNode = { tag: '', attrs: {}, children: [] };
  const stack: ElementNode[] = [root];
  let last = 0;

  for (const match of html.matchAll(/<(\/?)([a-z]+)([^>]*?)(\s*\/?)>/g)) {
    const index = match.index ?? 0;
    if (index > last) {
      stack[stack.length - 1].children.push(html.slice(last, index));
    }
    last = index + match[0].length;

    const [, closing, tag, rawAttrs, selfClosing] = match;
    if (closing) {
      if (stack.length > 1) stack.pop();
    } else if (selfClosing.includes('/') || tag === 'br') {
      stack[stack.length - 1].children.push({
        tag,
        attrs: rawAttrs ? parseAttrs(rawAttrs) : {},
        children: [],
      });
    } else {
      const node: ElementNode = {
        tag,
        attrs: rawAttrs ? parseAttrs(rawAttrs) : {},
        children: [],
      };
      stack[stack.length - 1].children.push(node);
      stack.push(node);
    }
  }

  if (last < html.length) {
    stack[stack.length - 1].children.push(html.slice(last));
  }
  return root.children;
};

/** Escaped text inside a node, with all child markup unwrapped (iterative). */
const textOnly = (root: Node): string => {
  const out: string[] = [];
  const stack: Node[] = [root];
  while (stack.length) {
    const node = stack.pop() as Node;
    if (typeof node === 'string') {
      out.push(node);
    } else {
      for (let i = node.children.length - 1; i >= 0; i -= 1) {
        stack.push(node.children[i]);
      }
    }
  }
  return out.join('');
};

const emitMention = (
  node: ElementNode,
  items: StoredMentionItem[],
  out: string[],
) => {
  out.push(
    `<span class="mention-container" data-type="mention" data-items="${escapeAttr(
      JSON.stringify(items),
    )}">`,
  );
  let itemIndex = 0;
  for (const child of node.children) {
    if (typeof child === 'string') {
      out.push(child);
    } else if (child.tag === 'a' && itemIndex < items.length) {
      const attrs = mentionLinkAttributes(items[itemIndex++]);
      out.push(`<a ${formatAttrs(attrs)}>${textOnly(child)}</a>`);
    } else {
      out.push(textOnly(child));
    }
  }
  out.push('</span>');
};

/**
 * Reduces a comment body to what comments may hold: `<p>`, `<br />`,
 * validated mention spans (at most `MAX_COMMENT_MENTIONS` items across the
 * body, each link rebuilt from its item), and the hidden legacy block some
 * imported comments end with.
 *
 * Widen this and the comment composer together: whatever the composer cannot
 * show is dropped the first time someone edits the comment.
 */
export const sanitizeCommentHtml = (html: string): string => {
  const cleaned = sanitizeHtml({ html, allowlist: COMMENT_TAGS });
  // Fast path: plain prose with no span, link or div needs no second pass.
  if (!/<(?:span|a|div)[\s>]/.test(cleaned)) return cleaned;

  type Task = { kind: 'node'; node: Node } | { kind: 'close'; tag: string };
  const nodes = parseSanitized(cleaned);
  const tasks: Task[] = [];
  const pushChildren = (children: Node[]) => {
    for (let i = children.length - 1; i >= 0; i -= 1) {
      tasks.push({ kind: 'node', node: children[i] });
    }
  };
  pushChildren(nodes);

  const out: string[] = [];
  let mentionCount = 0;

  while (tasks.length) {
    const task = tasks.pop() as Task;
    if (task.kind === 'close') {
      out.push(`</${task.tag}>`);
      continue;
    }

    const { node } = task;
    if (typeof node === 'string') {
      out.push(node);
      continue;
    }

    if (node.tag === 'br') {
      out.push('<br />');
    } else if (node.tag === 'p') {
      out.push('<p>');
      tasks.push({ kind: 'close', tag: 'p' });
      pushChildren(node.children);
    } else if (node.tag === 'div') {
      const uuid = node.attrs['data-legacy-annotation-uuid'];
      if (uuid) {
        const content = node.attrs['data-legacy-content'];
        out.push(
          `<div hidden data-legacy-annotation-uuid="${uuid}"${
            content !== undefined ? ` data-legacy-content="${content}"` : ''
          }></div>`,
        );
      } else {
        pushChildren(node.children);
      }
    } else if (node.tag === 'span' && node.attrs['data-type'] === 'mention') {
      const directLinks = node.children.filter((c) => isElement(c, 'a')).length;
      const items = storedMentionItems(
        decodeAttr(node.attrs['data-items'] ?? ''),
      )?.slice(0, directLinks);
      if (items?.length && mentionCount + items.length <= MAX_COMMENT_MENTIONS) {
        mentionCount += items.length;
        emitMention(node, items, out);
      } else {
        pushChildren(node.children);
      }
    } else {
      // Plain `span` or bare `a`: unwrap, keeping content.
      pushChildren(node.children);
    }
  }

  return out.join('').trim();
};
