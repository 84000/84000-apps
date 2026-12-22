'use client';

import { memo } from 'react';
import type { PassageMeta } from '@eightyfourthousand/lib-doc-model';

import type { StackController } from './StackController';
import { glossaryRowChrome } from './glossary-row';
import { PassageSkeleton } from './PassageSkeleton';
import { StackRow } from './StackRow';
import { StaticPassageHTML } from './StaticPassage';

/**
 * The cheap tier of the stack: pre-rendered HTML for passages that don't
 * currently carry a live editor.
 *
 * Carries `tiptap` for typography and `pm-text-metrics` for the four
 * layout-affecting properties a mounted editor gets from `.ProseMirror`.
 * Without the latter the text re-wraps the moment a row swaps to an editor, and
 * because focusing a passage makes it *and both neighbours* live, three rows
 * re-wrap at once and everything below them jumps.
 *
 * A passage outside the hydration window has no document and so no HTML. That
 * is the ordinary state for most of a long work, not a failure — the row draws
 * a placeholder at its estimated height and fills in when the window reaches
 * it.
 */
export const StaticPassageRow = memo(
  ({
    controller,
    meta,
    selected,
    movable,
    tibetan,
    tibetanLead,
  }: {
    controller: StackController;
    meta: PassageMeta;
    selected?: boolean;
    /** Whether the row shows a handle to move it. */
    movable?: boolean;
    /** The Tibetan source, in Compare; undefined outside it. */
    tibetan?: string;
    /** The Compare column's top margin, from the passage's first block. */
    tibetanLead?: string;
  }) => {
    const html = controller.getStaticHTML(meta.uuid);
    const look = controller.rowStyle(meta);

    return (
      <StackRow
        uuid={meta.uuid}
        label={meta.label}
        bookmarked={controller.showsBookmark(meta.uuid)}
        selected={selected}
        movable={movable}
        tibetan={tibetan}
        tibetanLead={tibetanLead}
        references={controller.getReferences(meta.uuid)}
        className={look.className}
        contentStyle={look.style}
        blank={controller.isBlankRow(meta)}
        {...glossaryRowChrome(controller, meta.uuid)}
      >
        {html === null ? (
          <PassageSkeleton
            height={controller.estimateContentHeight(meta.uuid)}
            sized={controller.hasSizeFor(meta.uuid)}
          />
        ) : (
          <StaticPassageHTML html={html} editable={!controller.isReadOnly()} />
        )}
      </StackRow>
    );
  },
);
