import { Extension } from '@tiptap/core';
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

type Press = { x: number; y: number; moved: boolean; opened: boolean };

/** Each view's mousedown whose click is still to come. */
const pressed = new WeakMap<EditorView, Press>();

/** How far a press may move and still be a click, as in prosemirror-view. */
const CLICK_TOLERANCE = 4;

const movedFrom = (press: Press, event: MouseEvent) =>
  Math.abs(event.clientX - press.x) > CLICK_TOLERANCE ||
  Math.abs(event.clientY - press.y) > CLICK_TOLERANCE;

/** Opens a link from the view's click handler: a click inside the selection, or a tap. */
const OpenLinkOnClick = new Plugin({
  props: {
    handleClick: (view, _pos, event) => {
      const opened = openLink(view, event);
      const press = pressed.get(view);
      if (opened && press) press.opened = true;
      return opened;
    },
  },
});

/**
 * Opens a link on any other plain left click. prosemirror-view 1.43+ runs the
 * view's click handler, which Tiptap's `openOnClick` used, only for a click
 * inside the selection or a tap. This plugin runs last, so it sees only a
 * press no other plugin claimed, which is when the view would have run that
 * handler. A press that moved, or a click with no press, opens nothing.
 */
const OpenLinkOnPlainClick = new Plugin({
  props: {
    handleDOMEvents: {
      mousedown: (view, event) => {
        pressed.set(view, {
          x: event.clientX,
          y: event.clientY,
          moved: false,
          opened: false,
        });
        return false;
      },
      mousemove: (view, event) => {
        const press = pressed.get(view);
        if (press && movedFrom(press, event)) press.moved = true;
        return false;
      },
      click: (view, event) => {
        const press = pressed.get(view);
        pressed.delete(view);
        return (
          !!press &&
          !press.opened &&
          !press.moved &&
          !movedFrom(press, event) &&
          event.detail <= 1 &&
          view.state.selection.empty &&
          openLink(view, event)
        );
      },
    },
  },
});

/**
 * Adds {@link OpenLinkOnPlainClick} after every other extension's plugins.
 * Tiptap treats a priority of 0 as its default of 100, so this uses 1.
 */
const LinkPlainClick = Extension.create({
  name: 'linkPlainClick',
  priority: 1,
  addProseMirrorPlugins: () => [OpenLinkOnPlainClick],
});

export const Link = LinkSSR.extend({
  addExtensions() {
    return [...(this.parent?.() ?? []), LinkPlainClick];
  },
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
