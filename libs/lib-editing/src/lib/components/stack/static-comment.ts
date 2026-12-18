import { Transform } from '@tiptap/pm/transform';
import type { PassageDoc } from '@eightyfourthousand/lib-doc-model';

export type StaticSelectionRect = {
  top: number;
  bottom: number;
  left: number;
  right: number;
  width: number;
  height: number;
};

export type StaticSelection = {
  passageUuid: string;
  start: number;
  end: number;
  rect: StaticSelectionRect;
};

/**
 * Elements rendered into static passage HTML whose text does not live in
 * `passages.content`: endnote superscripts (`<sup type="endNoteLink">`) and
 * inline mention atoms (`<span data-type="mention">`).
 */
const isSyntheticNode = (node: Node): boolean =>
  node.nodeType === Node.ELEMENT_NODE &&
  ((node as Element).getAttribute('type') === 'endNoteLink' ||
    (node as Element).getAttribute('data-type') === 'mention');

const elementOf = (node: Node): Element | null =>
  node.nodeType === Node.ELEMENT_NODE
    ? (node as Element)
    : node.parentElement;

/**
 * Maps a DOM `(targetNode, targetOffset)` boundary inside a static passage's
 * `.tiptap` container to its UTF-16 character offset in `passages.content`.
 */
export const textOffsetAt = (
  container: Node,
  targetNode: Node,
  targetOffset: number,
): number => {
  let offset = 0;
  let found = false;

  const walk = (node: Node) => {
    if (found) return;
    if (isSyntheticNode(node)) {
      if (node === targetNode || node.contains(targetNode)) {
        found = true;
      }
      return;
    }
    if (node === targetNode) {
      if (node.nodeType === Node.TEXT_NODE) {
        offset += Math.min(
          Math.max(targetOffset, 0),
          node.textContent?.length ?? 0,
        );
        found = true;
        return;
      }
      const children = node.childNodes;
      const limit = Math.min(Math.max(targetOffset, 0), children.length);
      for (let i = 0; i < limit; i++) {
        walk(children[i]);
        if (found) return;
      }
      found = true;
      return;
    }
    if (node.nodeType === Node.TEXT_NODE) {
      offset += node.textContent?.length ?? 0;
      return;
    }
    const children = node.childNodes;
    for (let i = 0; i < children.length; i++) {
      walk(children[i]);
      if (found) return;
    }
  };

  walk(container);
  return offset;
};

/**
 * Resolves a browser `Range` inside `root` into a single-passage static
 * selection with UTF-16 offsets matching `passages.content`.
 *
 * Returns `null` for collapsed ranges, cross-passage selections, selections
 * outside static `.tiptap` content (e.g. labels, Tibetan compare column, or
 * live `contenteditable` editors), or selections covering only synthetic nodes.
 */
export const staticSelectionFromRange = (
  range: Range,
  root: Element,
): StaticSelection | null => {
  if (range.collapsed) return null;

  const startEl = elementOf(range.startContainer);
  const endEl = elementOf(range.endContainer);
  if (!startEl || !endEl) return null;

  const startContent = startEl.closest('.tiptap');
  const endContent = endEl.closest('.tiptap');
  if (!startContent || startContent !== endContent) return null;
  if (!root.contains(startContent)) return null;
  if (
    startContent.closest('[contenteditable="true"]') ||
    startContent.querySelector('.ProseMirror')
  ) {
    return null;
  }

  const row = startContent.closest<HTMLElement>('[data-stack-passage]');
  const passageUuid = row?.dataset['stackPassage'];
  if (!passageUuid) return null;

  const start = textOffsetAt(
    startContent,
    range.startContainer,
    range.startOffset,
  );
  const end = textOffsetAt(startContent, range.endContainer, range.endOffset);
  if (end <= start) return null;

  const box = range.getBoundingClientRect();
  return {
    passageUuid,
    start,
    end,
    rect: {
      top: box.top,
      bottom: box.bottom,
      left: box.left,
      right: box.right,
      width: box.width,
      height: box.height,
    },
  };
};

/**
 * Applies a persisted `comment` mark to a held `PassageDoc` under
 * `REMOTE_ORIGIN` so the static row re-renders with the highlight immediately
 * without marking the document dirty or adding to its undo stack.
 */
export const addCommentMarkToPassageDoc = (
  doc: PassageDoc,
  {
    annotationUuid,
    commentUuid,
    start,
    end,
    toh,
  }: {
    annotationUuid: string;
    commentUuid: string;
    start: number;
    end: number;
    toh?: string | null;
  },
): boolean => {
  if (start < 0 || end <= start) return false;
  const root = doc.toNode();
  const markType = root.type.schema.marks['comment'];
  if (!markType) return false;

  const mark = markType.create({
    uuid: annotationUuid,
    comment: commentUuid,
    ...(toh ? { toh } : {}),
  });

  const tr = new Transform(root);
  let textPos = 0;
  let applied = false;

  root.descendants((node, pos) => {
    if (!node.isText || !node.text) return true;
    const len = node.text.length;
    const nodeStart = textPos;
    const nodeEnd = textPos + len;
    textPos = nodeEnd;

    const overlapStart = Math.max(start, nodeStart);
    const overlapEnd = Math.min(end, nodeEnd);
    if (overlapStart < overlapEnd) {
      tr.addMark(
        pos + (overlapStart - nodeStart),
        pos + (overlapEnd - nodeStart),
        mark,
      );
      applied = true;
    }
    return false;
  });

  if (!applied) return false;
  doc.adjust(tr.doc.toJSON());
  doc.addKnownCommentAnnotation(annotationUuid);
  return true;
};
