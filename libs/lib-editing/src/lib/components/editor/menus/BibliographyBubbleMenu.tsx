'use client';

import { Editor } from '@tiptap/core';
import type { CommentEntityType } from '@eightyfourthousand/data-access';
import { BubbleMenu } from '@tiptap/react/menus';
import {
  ScrollArea,
  Separator,
  ScrollBar,
  TooltipProvider,
} from '@eightyfourthousand/design-system';
import { useRef } from 'react';
import { CommentSelector } from './selectors/CommentSelector';
import { ForeignSelector } from './selectors/ForeignSelector';
import { GlossarySelector } from './selectors/GlossarySelector';
import { LinkSelector } from './selectors/LinkSelector';
import { MentionSelector } from './selectors/MentionSelector';
import { InlineMarkButtons } from './selectors/TranslationTextButtons';
import { useDismissBubbleMenu } from './useDismissBubbleMenu';

/**
 * The formatting a bibliography entry takes: inline marks, and comments. A
 * glossary definition takes the same set, so its rows use this menu too, with
 * `commentEntityType` saying which kind of entry a comment is written on.
 */
export const BibliographyBubbleMenu = ({
  editor,
  commentEntityType = 'bibliography',
}: {
  editor: Editor | null;
  commentEntityType?: Extract<CommentEntityType, 'bibliography' | 'glossary'>;
}) => {
  const menuRef = useRef<HTMLDivElement>(null);
  useDismissBubbleMenu(editor, menuRef);

  if (!editor) {
    return null;
  }

  return (
    <BubbleMenu
      ref={menuRef}
      editor={editor}
      appendTo={() => document.body}
      options={{
        placement: 'top',
        offset: 6,
      }}
      shouldShow={({ editor, state }) =>
        editor.isEditable && !state.selection.empty
      }
    >
      <TooltipProvider>
        <ScrollArea className="max-w-[90vw] rounded-md border bg-popover shadow-xl z-50">
          <div className="flex">
            <InlineMarkButtons editor={editor} />
            <ForeignSelector editor={editor} />
            <Separator orientation="vertical" className="h-10" />
            <GlossarySelector editor={editor} />
            <MentionSelector editor={editor} />
            <LinkSelector editor={editor} />
            <CommentSelector editor={editor} entityType={commentEntityType} />
          </div>
          <ScrollBar orientation="horizontal" />
        </ScrollArea>
      </TooltipProvider>
    </BubbleMenu>
  );
};
