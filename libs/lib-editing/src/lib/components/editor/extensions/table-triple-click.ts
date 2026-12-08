import { Plugin } from '@tiptap/pm/state';
import { CellSelection, cellAround } from '@tiptap/pm/tables';

/**
 * Selects the whole cell on a triple click. prosemirror-tables does this from
 * the view's triple-click handler, which prosemirror-view 1.43+ no longer runs
 * for mouse input.
 */
export const TripleClickSelectsCell = new Plugin({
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
