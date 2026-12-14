'use client';

import { deepEqual } from '@eightyfourthousand/lib-utils';
import { useEffect } from 'react';
import { toast } from '@eightyfourthousand/design-system';

import type { StackController } from './StackController';

/** How far the pointer must travel before a press counts as a drag. */
const DRAG_SLOP_PX = 4;

/** Which way Shift and each arrow key move a passage selection's focus. */
const ARROW_STEP: Partial<Record<string, -1 | 1>> = {
  ArrowUp: -1,
  ArrowLeft: -1,
  ArrowDown: 1,
  ArrowRight: 1,
};

const passageUuidFor = (node: Node | null): string | null => {
  const element =
    node instanceof Element ? node : (node?.parentElement ?? null);
  return (
    element?.closest<HTMLElement>('[data-stack-passage]')?.dataset[
      'stackPassage'
    ] ?? null
  );
};

/** Whether a node is in the Tibetan column a Compare row draws. */
export const inCompareSource = (node: Node | null): boolean => {
  const element =
    node instanceof Element ? node : (node?.parentElement ?? null);
  return !!element?.closest('[data-compare-source]');
};

/** The passage under a point on screen, if any. */
const passageUuidAt = (x: number, y: number): string | null =>
  passageUuidFor(document.elementFromPoint(x, y));

/**
 * Selection that spans passage rows, and the clipboard operations on it.
 *
 * A selection crossing a row boundary snaps to whole passages. Each row is its
 * own editor, and a browser confines a selection that begins inside one
 * `contenteditable` to that element — so a partial range across rows cannot be
 * acquired by dragging, whatever the model could represent. The passage is
 * already the unit of the spine, of a save and of undo, so it is the unit
 * here.
 *
 * Which also means the drag is tracked by pointer position rather than by
 * `selectionchange`: the browser never reports a selection leaving the row it
 * started in, so there is nothing to listen for.
 *
 * Off when `enabled` is false: a read-only stack has no editors, so the
 * browser's own selection crosses rows freely.
 */
export const useStackSelection = (
  controller: StackController,
  enabled = true,
) => {
  useEffect(() => {
    if (!enabled) return;
    let anchorUuid: string | null = null;
    let origin: { x: number; y: number } | null = null;

    const onMouseDown = (event: MouseEvent) => {
      if (event.button !== 0) return;
      // The Tibetan beside a passage in Compare is text to select and copy.
      const uuid = inCompareSource(event.target as Node)
        ? null
        : passageUuidFor(event.target as Node);
      // Stopped too, so the row's own click-to-focus does not mount an editor
      // under the selection.
      if (event.shiftKey && extendTo(uuid)) {
        event.preventDefault();
        event.stopPropagation();
        return;
      }
      // A press anywhere begins a new selection; the old one goes whether or
      // not this one turns into a drag.
      controller.clearPassageSelection();
      anchorUuid = uuid;
      origin = anchorUuid ? { x: event.clientX, y: event.clientY } : null;
    };

    const onMouseMove = (event: MouseEvent) => {
      if (!anchorUuid || !origin) return;
      // Buttons released outside the window: the drag is over and no mouseup
      // ever arrived.
      if (!(event.buttons & 1)) {
        anchorUuid = null;
        origin = null;
        return;
      }
      if (
        Math.abs(event.clientX - origin.x) < DRAG_SLOP_PX &&
        Math.abs(event.clientY - origin.y) < DRAG_SLOP_PX
      ) {
        return;
      }

      const overUuid = passageUuidAt(event.clientX, event.clientY);
      if (!overUuid) return;
      // Still inside the row the drag began in: an ordinary text selection,
      // which the editor handles.
      if (overUuid === anchorUuid && !controller.hasPassageSelection()) return;

      controller.setPassageSelection(anchorUuid, overUuid);
      // Every move, not only the ones that change the run: the drag that
      // began inside a row goes on extending that row's own selection
      // underneath this one, and two highlights would be visible at once.
      dropNativeSelection();
    };

    /**
     * Shift-click: select whole passages from the selection's anchor, or from
     * the focused passage, to the one clicked. A click inside the focused
     * passage is the editor's own.
     */
    const extendTo = (uuid: string | null) => {
      const anchor =
        controller.getPassageSelection()?.anchorUuid ??
        controller.getFocusedUuid();
      if (!uuid || !anchor) return false;
      if (uuid === anchor && !controller.hasPassageSelection()) return false;
      controller.setPassageSelection(anchor, uuid);
      return true;
    };

    /**
     * Let go of the browser's own selection.
     *
     * A passage selection is drawn by the stack, so the blue one beneath it is
     * a second highlight of a different shape saying the same thing.
     */
    const dropNativeSelection = () => {
      const selection = window.getSelection();
      if (selection && !selection.isCollapsed) selection.removeAllRanges();
    };

    // Refuse a *new* selection while passages are selected. Clearing alone
    // leaves the browser free to start another on the next movement, which is
    // what made the blue flicker back.
    const onSelectStart = (event: Event) => {
      if (!controller.hasPassageSelection()) return;
      event.preventDefault();
    };

    const endDrag = () => {
      anchorUuid = null;
      origin = null;
      // The release itself can leave a range behind on the anchor row.
      if (controller.hasPassageSelection()) dropNativeSelection();
    };

    const onKeyDown = (event: KeyboardEvent) => {
      if (!controller.hasPassageSelection()) return;

      if (event.key === 'Escape') {
        controller.clearPassageSelection();
        return;
      }

      const step = event.shiftKey ? ARROW_STEP[event.key] : undefined;
      if (step) {
        event.preventDefault();
        const focus = controller.getPassageSelection()?.focusUuid;
        if (focus) controller.extendPassageSelection(focus, step);
        return;
      }

      // Cut: the browser will not mutate a selection it does not own, so the
      // clipboard write and the delete are both ours. `cut` does not fire for
      // a selection spanning non-editable rows, hence the keystroke.
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'x') {
        const serialized = controller.serializePassageSelection();
        if (!serialized) return;
        event.preventDefault();
        event.stopPropagation();
        const copied = controller.selectedUuids();
        // Only what was copied, and only once it is on the clipboard.
        void writeClipboard(serialized).then(
          (written) =>
            written &&
            deepEqual(controller.selectedUuids(), copied) &&
            controller.deletePassageSelection(),
        );
        return;
      }

      if (event.key !== 'Backspace' && event.key !== 'Delete') return;
      event.preventDefault();
      event.stopPropagation();
      const count = controller.selectedUuids().length;
      void controller.deletePassageSelection().then((done) => {
        if (!done || count < 2) return;
        // Several passages go at a keystroke, so say so and offer the way back.
        const deleted = controller.work.log.peekUndo();
        toast(`Deleted ${count} passages`, {
          action: {
            label: 'Undo',
            // Only while the delete is still the last thing done: otherwise
            // the button would undo something else.
            onClick: () => {
              if (controller.work.log.peekUndo() === deleted) controller.undo();
            },
          },
        });
      });
    };

    /** Whether the clipboard now holds the selection. */
    const writeClipboard = async ({
      text,
      html,
    }: {
      text: string;
      html: string;
    }): Promise<boolean> => {
      try {
        await navigator.clipboard.write([
          new ClipboardItem({
            'text/plain': new Blob([text], { type: 'text/plain' }),
            'text/html': new Blob([html], { type: 'text/html' }),
          }),
        ]);
        return true;
      } catch {
        // rich write unavailable (permissions/browser) — plain text will do
        return navigator.clipboard.writeText(text).then(
          () => true,
          (error) => {
            console.error('failed to write clipboard', error);
            return false;
          },
        );
      }
    };

    // The event rather than the keystroke, so the Edit menu and the context
    // menu take this path too, and the clipboard is written synchronously.
    const onCopy = (event: ClipboardEvent) => {
      if (!controller.hasPassageSelection()) return;
      const serialized = controller.serializePassageSelection();
      if (!serialized || !event.clipboardData) return;
      event.preventDefault();
      event.stopPropagation();
      event.clipboardData.setData('text/plain', serialized.text);
      event.clipboardData.setData('text/html', serialized.html);
    };

    // HTML first: it carries the passage boundaries and every annotation.
    // Plain text is the fallback for a clipboard holding nothing else.
    const onPaste = (event: ClipboardEvent) => {
      if (!controller.hasPassageSelection()) return;
      const html = event.clipboardData?.getData('text/html') ?? '';
      const text = event.clipboardData?.getData('text/plain') ?? '';
      event.preventDefault();
      event.stopPropagation();
      void controller.pastePassageSelection({ html, text });
    };

    // Document-level: with static rows the selection can exist while focus
    // sits on <body>, so a container listener would never hear these.
    document.addEventListener('mousedown', onMouseDown, true);
    document.addEventListener('mousemove', onMouseMove, true);
    document.addEventListener('mouseup', endDrag, true);
    document.addEventListener('selectstart', onSelectStart, true);
    document.addEventListener('keydown', onKeyDown, true);
    document.addEventListener('copy', onCopy, true);
    document.addEventListener('paste', onPaste, true);

    return () => {
      document.removeEventListener('mousedown', onMouseDown, true);
      document.removeEventListener('mousemove', onMouseMove, true);
      document.removeEventListener('mouseup', endDrag, true);
      document.removeEventListener('selectstart', onSelectStart, true);
      document.removeEventListener('keydown', onKeyDown, true);
      document.removeEventListener('copy', onCopy, true);
      document.removeEventListener('paste', onPaste, true);
    };
  }, [controller, enabled]);
};
