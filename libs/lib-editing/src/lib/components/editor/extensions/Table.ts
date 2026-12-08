import {
  TABLE_CELL_STYLE,
  TABLE_HEAD_STYLE,
  TABLE_ROW_STYLE,
  TABLE_STYLE,
} from '@eightyfourthousand/design-system';
import { cn } from '@eightyfourthousand/lib-utils';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { Plugin } from '@tiptap/pm/state';
import { CellSelection, cellAround } from '@tiptap/pm/tables';
import { TableKit as TipTapTableKit, TableView } from '@tiptap/extension-table';

const TABLE_CLASS = cn(TABLE_STYLE, 'mt-5 mb-10');

/**
 * Table node view that keeps the table's classes, which TipTap's own view
 * drops, so a live editor matches static and SSR HTML.
 */
class StyledTableView extends TableView {
  constructor(node: ProseMirrorNode, cellMinWidth: number) {
    super(node, cellMinWidth);
    this.table.className = TABLE_CLASS;
  }
}

/**
 * Selects the whole cell on a triple click. prosemirror-tables does this from
 * the view's triple-click handler, which prosemirror-view 1.43+ no longer runs
 * for mouse input.
 */
const TripleClickSelectsCell = new Plugin({
  props: {
    handleDOMEvents: {
      mousedown: (view, event) => {
        if (event.detail !== 3 || event.button !== 0) return false;
        if (event.metaKey || event.ctrlKey) return false;
        const pos = view.posAtCoords({
          left: event.clientX,
          top: event.clientY,
        });
        const $cell = pos && cellAround(view.state.doc.resolve(pos.pos));
        if (!$cell) return false;
        view.dispatch(view.state.tr.setSelection(new CellSelection($cell)));
        event.preventDefault();
        return true;
      },
    },
  },
});

export const TableKit = TipTapTableKit.extend({
  addProseMirrorPlugins() {
    return [...(this.parent?.() ?? []), TripleClickSelectsCell];
  },
}).configure({
  table: {
    cellMinWidth: 100,
    HTMLAttributes: {
      class: TABLE_CLASS,
    },
    View: StyledTableView,
  },
  tableRow: {
    HTMLAttributes: {
      class: TABLE_ROW_STYLE,
    },
  },
  tableHeader: {
    HTMLAttributes: {
      class: cn(TABLE_HEAD_STYLE, 'ps-0'),
    },
  },
  tableCell: {
    HTMLAttributes: {
      class: cn(TABLE_CELL_STYLE, 'ps-0'),
    },
  },
});
