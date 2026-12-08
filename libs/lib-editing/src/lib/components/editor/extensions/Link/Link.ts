import { Plugin } from '@tiptap/pm/state';
import type { EditorView } from '@tiptap/pm/view';
import { v4 as uuidv4 } from 'uuid';
import { createMarkViewDom, registerEditorElement } from '../../util';
import { LinkSSR } from './Link.ssr';

const openLink = (view: EditorView, event: MouseEvent) => {
  if (event.button !== 0 || event.shiftKey || !view.editable) return false;
  const link =
    event.target instanceof Element ? event.target.closest('a') : null;
  if (!link?.href || !view.dom.contains(link)) return false;
  window.open(link.href, link.target);
  return true;
};

/**
 * Views with a mousedown whose click is still to come, and whether the view's
 * click handler has already opened a link for it.
 */
const pressed = new WeakMap<EditorView, { opened: boolean }>();

/**
 * Opens a link on a plain left click. prosemirror-view 1.43+ runs the view's
 * click handler, which Tiptap's `openOnClick` uses, only for a click inside
 * the selection or a tap; any other click is caught once it has placed the
 * caret. As before, a click with no mousedown in the editor opens nothing.
 */
const OpenLinkOnClick = new Plugin({
  props: {
    handleClick: (view, _pos, event) => {
      const opened = openLink(view, event);
      const press = pressed.get(view);
      if (opened && press) press.opened = true;
      return opened;
    },
    handleDOMEvents: {
      mousedown: (view) => {
        pressed.set(view, { opened: false });
        return false;
      },
      click: (view, event) => {
        const press = pressed.get(view);
        pressed.delete(view);
        return (
          press?.opened === false &&
          event.detail <= 1 &&
          view.state.selection.empty &&
          openLink(view, event)
        );
      },
    },
  },
});

export const Link = LinkSSR.extend({
  addProseMirrorPlugins() {
    return [...(this.parent?.() ?? []), OpenLinkOnClick];
  },
  addCommands() {
    const name = this.name;
    return {
      ...this.parent?.(),
      setLink(attributes) {
        return ({ commands }) => {
          return commands.setMark(name, {
            ...attributes,
            uuid: uuidv4(),
          });
        };
      },
      toggleLink() {
        return ({ commands }) => {
          return commands.toggleMark(name, { uuid: uuidv4() });
        };
      },
    };
  },
  addMarkView() {
    return (props) => {
      const { dom } = createMarkViewDom({
        ...props,
        element: 'a',
      });

      dom.setAttribute('href', props.mark.attrs.href);
      dom.setAttribute('target', '_blank');
      dom.setAttribute('rel', 'noreferrer');

      // Set uuid attribute for HoverCardProvider identification
      if (props.mark.attrs.uuid) {
        dom.setAttribute('uuid', props.mark.attrs.uuid);
      }

      // Detection is unconditional; whether a card is offered is decided at
      // the application level, not by this editor's editability.
      dom.setAttribute('type', 'link');
      registerEditorElement(dom, props.editor);

      return {
        dom,
        contentDOM: dom,
      };
    };
  },
}).configure({
  openOnClick: false,
});
