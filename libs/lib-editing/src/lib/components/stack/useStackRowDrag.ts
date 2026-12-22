'use client';

import { type RefObject, useEffect, useState } from 'react';
import { toast } from '@eightyfourthousand/design-system';

import type { StackController } from './StackController';
import {
  type MovePlan,
  type MoveTarget,
  planRowMove,
  pointedTarget,
  steppedTarget,
  stepRange,
} from './stack-move';

/** How far a press on a handle moves before it is a drag. */
const DRAG_SLOP_PX = 4;

/** How near the scroller's edge a drag scrolls it, and by how much a frame. */
const EDGE_PX = 48;
const EDGE_STEP_PX = 16;

/** A move in progress: what moves, and where it would land now. */
export type StackRowDrag = {
  plan: MovePlan;
  target: MoveTarget | null;
};

const handleOf = (target: EventTarget | null) =>
  (target instanceof Element ? target : null)?.closest<HTMLElement>(
    '[data-move-handle]',
  ) ?? null;

const labelOf = (controller: StackController, uuid: string) =>
  controller.getMeta(uuid)?.label || 'passage';

/**
 * Moving passages by their handles: dragged with a pointer, or lifted with
 * Space or Enter, stepped with the arrow keys and dropped with Space or
 * Enter. Escape cancels either. A selection of passages moves together when
 * the handle is on one of them.
 *
 * Drops land only in this stack, so a passage never leaves its tab.
 */
export const useStackRowDrag = ({
  parentRef,
  controller,
  scroller,
  scrollToRow,
}: {
  parentRef: RefObject<HTMLDivElement | null>;
  controller: StackController;
  scroller: HTMLElement | null;
  scrollToRow: (uuid: string) => void;
}) => {
  const [drag, setDrag] = useState<StackRowDrag | null>(null);
  const [announcement, setAnnouncement] = useState('');
  const movable = controller.restructures();

  useEffect(() => {
    const container = parentRef.current;
    if (!container || !movable) return;

    /** The plan for moving the passage `uuid`, or null, saying why. */
    const planFor = (uuid: string) => {
      const selected = controller.selectedUuids();
      const uuids = selected.includes(uuid) ? selected : [uuid];
      const plan = planRowMove(controller.work, controller.getOrder(), uuids, {
        earlier: controller.hasEarlierPassages(),
        more: controller.hasMorePassages(),
      });
      if (typeof plan !== 'string') return plan;
      setAnnouncement(plan);
      toast(plan);
      return null;
    };

    const describe = (target: MoveTarget | null) =>
      target
        ? `${target.edge === 'before' ? 'Before' : 'After'} ${labelOf(controller, target.uuid)}`
        : 'Where it was';

    const drop = (current: StackRowDrag | null, focus: boolean) => {
      setDrag(null);
      if (!current?.target) {
        setAnnouncement('Move cancelled');
        return;
      }
      const head = current.plan.run[0];
      const moved = controller.movePassages(current.plan.run, current.target);
      setAnnouncement(
        moved ? `Moved. ${describe(current.target)}` : 'Not moved',
      );
      if (!focus) return;
      // The row is drawn again where it landed.
      requestAnimationFrame(() => {
        scrollToRow(head);
        requestAnimationFrame(() =>
          container
            .querySelector<HTMLElement>(`[data-move-handle="${head}"]`)
            ?.focus(),
        );
      });
    };

    // ------------------------------------------------------------ pointer

    let pointer: {
      id: number;
      uuid: string;
      x: number;
      y: number;
      current: StackRowDrag | null;
      frame: number;
      /** Edges that scroll: one the drag began beside waits to be left. */
      armed: { top: boolean; bottom: boolean } | null;
    } | null = null;

    const targetAt = (plan: MovePlan, x: number, y: number) => {
      const row = document
        .elementFromPoint(x, y)
        ?.closest<HTMLElement>('[data-stack-passage]');
      if (!row || !container.contains(row)) return null;
      const rect = row.getBoundingClientRect();
      return pointedTarget(
        plan,
        row.dataset['stackPassage'] ?? '',
        y < rect.top + rect.height / 2,
      );
    };

    const scrollNearEdge = () => {
      if (!pointer?.current || !scroller) return;
      const viewport =
        scroller === document.scrollingElement
          ? { top: 0, bottom: window.innerHeight }
          : scroller.getBoundingClientRect();
      // Only over this stack's column: a pointer over the other panel is not
      // asking this one to scroll.
      const column = container.getBoundingClientRect();
      const over = pointer.x >= column.left && pointer.x <= column.right;
      const nearTop = pointer.y < viewport.top + EDGE_PX;
      const nearBottom = pointer.y > viewport.bottom - EDGE_PX;
      const armed = (pointer.armed ??= { top: !nearTop, bottom: !nearBottom });
      armed.top ||= !nearTop;
      armed.bottom ||= !nearBottom;
      if (over && nearTop && armed.top) {
        scroller.scrollTop -= EDGE_STEP_PX;
      } else if (over && nearBottom && armed.bottom) {
        scroller.scrollTop += EDGE_STEP_PX;
      }
      const current = pointer.current;
      const target = targetAt(current.plan, pointer.x, pointer.y);
      if (
        target?.uuid !== current.target?.uuid ||
        target?.edge !== current.target?.edge
      ) {
        pointer.current = { ...current, target };
        setDrag(pointer.current);
      }
      pointer.frame = requestAnimationFrame(scrollNearEdge);
    };

    const endPointer = () => {
      if (pointer) cancelAnimationFrame(pointer.frame);
      pointer = null;
      document.body.style.removeProperty('cursor');
      window.removeEventListener('pointermove', onPointerMove, true);
      window.removeEventListener('pointerup', onPointerUp, true);
      window.removeEventListener('pointercancel', onPointerCancel, true);
    };

    const onPointerMove = (event: PointerEvent) => {
      if (!pointer || event.pointerId !== pointer.id) return;
      event.preventDefault();
      if (!pointer.current) {
        const far =
          Math.abs(event.clientX - pointer.x) > DRAG_SLOP_PX ||
          Math.abs(event.clientY - pointer.y) > DRAG_SLOP_PX;
        if (!far) return;
        const plan = planFor(pointer.uuid);
        if (!plan) return endPointer();
        pointer.current = { plan, target: null };
        document.body.style.cursor = 'grabbing';
        pointer.frame = requestAnimationFrame(scrollNearEdge);
      }
      pointer.x = event.clientX;
      pointer.y = event.clientY;
    };

    const onPointerUp = (event: PointerEvent) => {
      if (!pointer || event.pointerId !== pointer.id) return;
      const current = pointer.current;
      if (current) {
        const target = targetAt(current.plan, event.clientX, event.clientY);
        drop({ ...current, target }, false);
      }
      endPointer();
    };

    const onPointerCancel = () => {
      endPointer();
      setDrag(null);
    };

    const onPointerDown = (event: PointerEvent) => {
      const handle = handleOf(event.target);
      if (!handle || event.button !== 0) return;
      // No focus change, text selection or row click from this press.
      event.preventDefault();
      event.stopPropagation();
      pointer = {
        id: event.pointerId,
        uuid: handle.dataset['moveHandle'] ?? '',
        x: event.clientX,
        y: event.clientY,
        current: null,
        frame: 0,
        armed: null,
      };
      window.addEventListener('pointermove', onPointerMove, true);
      window.addEventListener('pointerup', onPointerUp, true);
      window.addEventListener('pointercancel', onPointerCancel, true);
    };

    // ----------------------------------------------------------- keyboard

    let lifted: {
      current: StackRowDrag;
      steps: number;
      handle: HTMLElement | null;
    } | null = null;

    const cancelLift = () => {
      if (!lifted) return;
      lifted = null;
      setDrag(null);
      setAnnouncement('Move cancelled');
    };

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && (pointer?.current || lifted)) {
        event.preventDefault();
        event.stopPropagation();
        endPointer();
        lifted = null;
        setDrag(null);
        setAnnouncement('Move cancelled');
        return;
      }
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      const handle = handleOf(event.target);
      const ours = !!handle && container.contains(handle);
      // A lifted row scrolled out of the window takes its focused handle with
      // it, and the keys then go to the page.
      const lost =
        !!lifted &&
        event.target === document.body &&
        !lifted.handle?.isConnected;
      if (!ours && !lost) return;
      const key = event.key;
      if (key === ' ' || key === 'Enter') {
        event.preventDefault();
        event.stopPropagation();
        if (lifted) {
          const current = lifted.current;
          lifted = null;
          drop(current, true);
          return;
        }
        const plan = planFor(handle?.dataset['moveHandle'] ?? '');
        if (!plan) return;
        lifted = { current: { plan, target: null }, steps: 0, handle };
        setDrag(lifted.current);
        setAnnouncement(
          `Moving ${labelOf(controller, plan.run[0])}. Use the arrow keys to move, Space to drop, Escape to cancel.`,
        );
        return;
      }
      if (!lifted || (key !== 'ArrowUp' && key !== 'ArrowDown')) return;
      event.preventDefault();
      event.stopPropagation();
      const range = stepRange(lifted.current.plan);
      const steps = Math.max(
        range.min,
        Math.min(range.max, lifted.steps + (key === 'ArrowUp' ? -1 : 1)),
      );
      const target = steppedTarget(lifted.current.plan, steps);
      lifted = { ...lifted, current: { ...lifted.current, target }, steps };
      setDrag(lifted.current);
      setAnnouncement(describe(target));
      if (target) scrollToRow(target.uuid);
    };

    // Focus moved elsewhere, or a press anywhere, ends a lift. A handle
    // scrolled out of the window is removed without a focus event.
    const onFocusOut = (event: FocusEvent) => {
      if (lifted && event.target === lifted.handle) cancelLift();
    };
    const onPressElsewhere = () => cancelLift();

    // Space on a focused button would also click it.
    const onKeyUp = (event: KeyboardEvent) => {
      if (event.key === ' ' && handleOf(event.target)) event.preventDefault();
    };

    container.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('keydown', onKeyDown, true);
    container.addEventListener('keyup', onKeyUp, true);
    container.addEventListener('focusout', onFocusOut);
    // An edit or undo under a lift leaves its plan stale. Loading more
    // passages as the lift scrolls does not.
    let lastEdit = controller.work.log.peekUndo();
    const unsubscribe = controller.subscribe(() => {
      const edit = controller.work.log.peekUndo();
      if (edit === lastEdit) return;
      lastEdit = edit;
      cancelLift();
    });
    window.addEventListener('pointerdown', onPressElsewhere, true);
    return () => {
      unsubscribe();
      container.removeEventListener('focusout', onFocusOut);
      window.removeEventListener('pointerdown', onPressElsewhere, true);
      endPointer();
      container.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('keydown', onKeyDown, true);
      container.removeEventListener('keyup', onKeyUp, true);
      setDrag(null);
    };
  }, [parentRef, controller, movable, scroller, scrollToRow]);

  return { drag, announcement };
};
