'use client';

import { type RefObject, useLayoutEffect, useRef } from 'react';

import { unitOf } from './stack-move';
import type { StackRowDrag } from './useStackRowDrag';

const rowIn = (container: HTMLElement, uuid: string) =>
  container.querySelector<HTMLElement>(`[data-stack-passage="${uuid}"]`);

/**
 * The line showing where a moved passage would land, and the rows being
 * moved, dimmed. Placed against the rows each frame while a move is under
 * way, as scrolling and measuring move them.
 */
export const StackDropIndicator = ({
  parentRef,
  drag,
}: {
  parentRef: RefObject<HTMLDivElement | null>;
  drag: StackRowDrag | null;
}) => {
  const lineRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const container = parentRef.current;
    const line = lineRef.current;
    if (!container || !line || !drag) return;
    const moving = drag.plan.run;
    let frame = 0;
    const place = () => {
      moving.forEach((uuid) =>
        rowIn(container, uuid)?.setAttribute('data-stack-moving', ''),
      );
      const unit = drag.target && unitOf(drag.plan, drag.target);
      const rows = (unit?.uuids ?? [])
        .map((uuid) => rowIn(container, uuid))
        .filter((row): row is HTMLElement => !!row);
      if (!drag.target || !rows.length) {
        line.style.display = 'none';
      } else {
        // Placed within whatever positions it, which a hidden line has none.
        line.style.display = 'block';
        const frameOf = (line.offsetParent as HTMLElement | null) ?? container;
        const origin = frameOf.getBoundingClientRect().top;
        const edge =
          drag.target.edge === 'before'
            ? rows[0].getBoundingClientRect().top
            : Math.max(
                ...rows.map((row) => row.getBoundingClientRect().bottom),
              );
        line.style.top = `${edge - origin}px`;
      }
      frame = requestAnimationFrame(place);
    };
    place();
    return () => {
      cancelAnimationFrame(frame);
      container
        .querySelectorAll('[data-stack-moving]')
        .forEach((row) => row.removeAttribute('data-stack-moving'));
    };
  }, [parentRef, drag]);

  if (!drag) return null;
  return (
    <div
      ref={lineRef}
      aria-hidden
      data-stack-drop-indicator=""
      className="pointer-events-none absolute inset-x-0 z-20 hidden h-0.5 -translate-y-1/2 rounded-full bg-primary"
    />
  );
};
