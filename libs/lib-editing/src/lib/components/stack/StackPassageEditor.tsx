'use client';

import { EditorContent, useEditor } from '@tiptap/react';
import { memo, useEffect, useMemo, useRef } from 'react';
import type { PassageMeta } from '@eightyfourthousand/lib-doc-model';

import type { StackController } from './StackController';
import { glossaryRowChrome } from './glossary-row';
import { PassageSkeleton } from './PassageSkeleton';
import { rowContentClass } from './row-classes';
import { StackRow } from './StackRow';
import { stackPerf } from './perf';

/**
 * One small TipTap editor bound to one passage's Yjs doc. Mounted only while
 * the passage is inside the live set; the document (and any edits) outlive the
 * editor in the work's passage store.
 *
 * The caller guarantees the passage is hydrated — `PassageStack` renders this
 * tier only for rows `controller.isLive` accepts, which requires a document.
 * Mounting on an unhydrated passage would bind the editor to an empty
 * document and overwrite the real content on the first keystroke.
 */
export const StackPassageEditor = memo(
  ({
    controller,
    meta,
    focused,
    selected,
    movable,
    tibetan,
    tibetanLead,
  }: {
    controller: StackController;
    meta: PassageMeta;
    focused: boolean;
    selected?: boolean;
    /** Whether the row shows a handle to move it. */
    movable?: boolean;
    /** The Tibetan source, in Compare; undefined outside it. */
    tibetan?: string;
    /** The Compare column's top margin, from the passage's first block. */
    tibetanLead?: string;
  }) => {
    const mountStart = useRef(0);
    const uuid = meta.uuid;

    const extensions = useMemo(() => {
      mountStart.current = performance.now();
      return controller.buildEditorExtensions(uuid);
    }, [controller, uuid]);

    const editor = useEditor(
      {
        extensions,
        immediatelyRender: false,
        shouldRerenderOnTransaction: false,
        // Neighbors premount non-editable so only the focused passage is a
        // contenteditable; the controller flips this on focus.
        editable: focused,
        editorProps: {
          attributes: {
            spellcheck: 'false',
            autocomplete: 'off',
            autocorrect: 'off',
            autocapitalize: 'off',
            class: 'focus:outline-none',
          },
        },
        onCreate: ({ editor: created }) => {
          controller.registerEditor(uuid, created);
          stackPerf.recordMount(performance.now() - mountStart.current);
        },
        onFocus: () => {
          // Clicks land directly in premounted neighbors — keep the live
          // window centered on wherever focus actually is.
          controller.notifyFocused(uuid);
        },
        onDestroy: () => {
          controller.unregisterEditor(uuid);
        },
      },
      [controller, uuid],
    );

    useEffect(() => {
      if (editor && editor.isEditable !== focused) {
        editor.setEditable(focused);
      }
    }, [editor, focused]);

    const look = controller.rowStyle(meta);

    return (
      <StackRow
        uuid={uuid}
        label={meta.label}
        bookmarked={controller.showsBookmark(uuid)}
        selected={selected}
        movable={movable}
        tibetan={tibetan}
        tibetanLead={tibetanLead}
        references={controller.getReferences(uuid)}
        className={look.className}
        contentStyle={look.style}
        {...glossaryRowChrome(controller, uuid)}
      >
        {/*
          `immediatelyRender` is off, so there is a frame or more with no
          editor and `EditorContent` draws an empty box. Without a placeholder
          the row keeps its height and shows nothing, which reads as content
          that failed rather than content arriving.
        */}
        {editor ? (
          <EditorContent
            editor={editor}
            className={rowContentClass(!controller.isReadOnly())}
          />
        ) : (
          <PassageSkeleton
            height={controller.estimateContentHeight(uuid)}
            sized={controller.hasSizeFor(uuid)}
          />
        )}
      </StackRow>
    );
  },
);
