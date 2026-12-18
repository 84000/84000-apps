import { getSchema, type Editor } from '@tiptap/core';
import type { NodeView } from '@tiptap/pm/view';

import { translationSSRExtensions } from '../translationSSRExtensions';
import { createPassageNodeView } from './passage-node-view';

const schema = getSchema(translationSSRExtensions);

const passage = (label: string, text: string) =>
  schema.nodeFromJSON({
    type: 'passage',
    attrs: { label },
    content: [
      {
        type: 'paragraph',
        content: text ? [{ type: 'text', text }] : [],
      },
    ],
  });

const view = (isEditable: boolean, node = passage('', '')) =>
  (
    createPassageNodeView as unknown as (props: {
      node: typeof node;
      editor: Partial<Editor>;
    }) => NodeView
  )({ node, editor: { isEditable } });

const isMarked = (nodeView: NodeView) =>
  (nodeView.dom as HTMLElement).hasAttribute('data-blank-passage');

describe('createPassageNodeView', () => {
  it('marks a blank passage in a reader', () => {
    expect(isMarked(view(false))).toBe(true);
  });

  it('never marks one in an editor', () => {
    expect(isMarked(view(true))).toBe(false);
  });

  it('follows the passage as it changes', () => {
    const nodeView = view(false);
    nodeView.update?.(passage('1.1', ''), [], undefined as never);
    expect(isMarked(nodeView)).toBe(false);
    nodeView.update?.(passage('', ' '), [], undefined as never);
    expect(isMarked(nodeView)).toBe(true);
    nodeView.update?.(passage('', 'Homage'), [], undefined as never);
    expect(isMarked(nodeView)).toBe(false);
  });
});
