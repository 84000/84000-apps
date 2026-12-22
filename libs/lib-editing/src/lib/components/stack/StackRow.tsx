'use client';

import type { CSSProperties, ReactNode } from 'react';
import { BookmarkIcon } from 'lucide-react';
import { cn } from '@eightyfourthousand/lib-utils';

import {
  PASSAGE_CONTENT_CLASS,
  PASSAGE_LABEL_CLASS,
  PASSAGE_REFERENCES_CLASS,
} from '../editor/extensions/Passage/classes';
import { BLANK_PASSAGE_ATTRIBUTE } from '../editor/extensions/Passage/blank-passage';
import type { PassageReference } from '../editor/extensions/Passage/PassageNode.ssr';
import { COMPARE_LEAD_DEFAULT } from '../editor/extensions/Passage/passage-chrome';
import { StackMoveHandle } from './StackMoveHandle';

/** A row's header and footer sit in the content's column. */
const PASSAGE_CHROME_CLASS = 'pl-6 @c/sidebar:pl-4';

/**
 * The shared frame of one stack row: the label gutter and the content column.
 *
 * Both tiers use it so a passage's height does not change when it swaps
 * between static HTML and a live editor. It replaces `PassageNode`'s node view
 * chrome, so it carries that chrome's classes and hooks — the label menu and
 * deep links both key off them.
 */
export const StackRow = ({
  uuid,
  label,
  bookmarked,
  selected,
  movable,
  references,
  tibetan,
  tibetanLead = COMPARE_LEAD_DEFAULT,
  className,
  contentStyle,
  header,
  footer,
  contentHidden,
  blank,
  children,
}: {
  uuid: string;
  label: string;
  /** The passages referring to this one, listed under it. */
  references?: PassageReference[];
  /**
   * The Tibetan source, drawn beside the passage in Compare. Undefined outside
   * Compare, and empty for a passage with no alignment.
   */
  tibetan?: string;
  /** The Tibetan column's top margin, lined up with the first block. */
  tibetanLead?: string;
  bookmarked?: boolean;
  /** Part of a passage selection, which the stack draws itself. */
  selected?: boolean;
  /** Shows a handle for moving the passage. */
  movable?: boolean;
  className?: string;
  /** Inline style for the content column, such as a nesting indent. */
  contentStyle?: CSSProperties;
  /** Drawn above the content, outside it: what a row shows but doesn't edit. */
  header?: ReactNode;
  /** Drawn below the content and its references. */
  footer?: ReactNode;
  /** Keep the content out of sight; the header or footer stands in for it. */
  contentHidden?: boolean;
  /** A reader's blank passage, hidden when none of its markers show. */
  blank?: boolean;
  children: ReactNode;
}) => (
  <div
    id={uuid}
    data-stack-passage={uuid}
    data-stack-selected={selected ? '' : undefined}
    {...(blank ? { [BLANK_PASSAGE_ATTRIBUTE]: '' } : {})}
    // No vertical padding: it would trap the first block's margin, dropping
    // the content below the label. Spacing comes from the block margins.
    className="group/row relative w-full scroll-mt-20 data-[stack-moving]:opacity-50"
  >
    <div className={PASSAGE_LABEL_CLASS} data-passage-label="" data-uuid={uuid}>
      {label}
    </div>
    {movable && <StackMoveHandle uuid={uuid} label={label} />}
    {bookmarked && (
      // Indicator only. Without this a click would focus the passage, which
      // the label above it deliberately does not do either.
      <div className="pointer-events-none absolute left-0.25 top-6 flex w-16 justify-end">
        <BookmarkIcon className="size-3 text-accent" fill="currentColor" />
      </div>
    )}
    {selected && (
      // The stack owns this highlight: a passage selection is not a DOM
      // selection, so nothing paints it otherwise.
      //
      // Its own layer rather than a background on the content box, because
      // that box's padding is what sets the text column — widening it to make
      // room on the right would re-wrap every row, which is the jump
      // `pm-text-metrics` exists to prevent. Inset from the left so it stops
      // short of the label gutter, and out to the right by as much, so the
      // text sits in the middle of it rather than against one edge. The room
      // on the right is the host's column padding.
      <div
        aria-hidden
        className="pointer-events-none absolute inset-y-0 left-3 -right-3 rounded-sm bg-accent/15 @c/sidebar:left-2 @c/sidebar:-right-2"
      />
    )}
    <div
      className={cn(
        tibetan !== undefined &&
          'flex w-full flex-col gap-2 md:flex-row md:gap-10',
      )}
    >
      <div className="w-full">
        {header && (
          <div className={PASSAGE_CHROME_CLASS} contentEditable={false}>
            {header}
          </div>
        )}
        <div
          // Positioned, so it paints over the highlight drawn before it.
          className={cn(
            PASSAGE_CONTENT_CLASS,
            selected && 'relative',
            contentHidden && 'hidden',
            className,
          )}
          style={contentStyle}
        >
          {children}
        </div>
        {!!references?.length && (
          // The markup `PassageNode` draws; the stack routes the clicks.
          <div className={PASSAGE_REFERENCES_CLASS} contentEditable={false}>
            {references.map((ref, index) => (
              <span key={ref.uuid}>
                {index > 0 && ', '}
                <a
                  href={`#${ref.uuid}`}
                  data-passage-reference=""
                  data-ref-uuid={ref.uuid}
                  data-ref-type={ref.type}
                  data-toh={ref.toh}
                >
                  {ref.label || ref.uuid.slice(0, 6)}
                </a>
              </span>
            ))}
          </div>
        )}
        {footer && (
          <div className={PASSAGE_CHROME_CLASS} contentEditable={false}>
            {footer}
          </div>
        )}
      </div>
      {tibetan !== undefined && (
        // The column `PassageNode` draws in Compare, kept out of the editor.
        <div
          className={cn(
            'passage-compare-source w-full',
            tibetan ? tibetanLead : `${COMPARE_LEAD_DEFAULT} hidden`,
          )}
          contentEditable={false}
          data-compare-source=""
        >
          <div className="passage pl-6 @c/sidebar:pl-4">
            <div className="passage-compare-text leading-7 font-tibetan text-lg whitespace-normal mt-1.5 pb-4 md:pb-2">
              {tibetan}
            </div>
          </div>
        </div>
      )}
    </div>
  </div>
);
