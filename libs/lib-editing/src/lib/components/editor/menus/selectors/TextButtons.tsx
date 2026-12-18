'use client';

import { cn } from '@eightyfourthousand/lib-utils';
import { Editor } from '@tiptap/core';
import { useEditorState } from '@tiptap/react';
import { Button } from '@eightyfourthousand/design-system';
import {
  BoldIcon,
  ItalicIcon,
  StrikethroughIcon,
  UnderlineIcon,
} from 'lucide-react';
import { LinkSelector } from './LinkSelector';
import { MenuTooltip } from './MenuTooltip';

interface SelectorResult {
  isBold: boolean;
  isItalic: boolean;
  isUnderline: boolean;
  isStrike: boolean;
}

const items = [
  {
    label: 'Bold',
    icon: BoldIcon,
    onClick: (editor: Editor) => {
      editor.chain().focus().toggleBold().run();
    },
    isActive: (state: SelectorResult) => state.isBold,
  },
  {
    label: 'Italic',
    icon: ItalicIcon,
    onClick: (editor: Editor) => {
      editor.chain().focus().toggleItalic().run();
    },
    isActive: (state: SelectorResult) => state.isItalic,
  },
  {
    label: 'Underline',
    icon: UnderlineIcon,
    onClick: (editor: Editor) => {
      editor.chain().focus().toggleUnderline().run();
    },
    isActive: (state: SelectorResult) => state.isUnderline,
  },
  {
    label: 'Strikethrough',
    icon: StrikethroughIcon,
    onClick: (editor: Editor) => {
      editor.chain().focus().toggleStrike().run();
    },
    isActive: (state: SelectorResult) => state.isStrike,
  },
];

export const TextButtons = ({ editor }: { editor: Editor }) => {
  const editorState = useEditorState<SelectorResult>({
    editor,
    selector: (instance) => ({
      isBold: instance.editor.isActive('bold'),
      isItalic: instance.editor.isActive('italic'),
      isUnderline: instance.editor.isActive('underline'),
      isStrike: instance.editor.isActive('strike'),
    }),
  });

  return (
    <>
      {items.map((item) => {
        return (
          <MenuTooltip key={item.label} label={item.label}>
            <Button
              variant="ghost"
              size="icon"
              aria-label={item.label}
              className="rounded-none flex-shrink-0"
              onClick={() => {
                item.onClick(editor);
              }}
            >
              <item.icon
                className={cn('size-4', {
                  'text-foreground': item.isActive(editorState),
                })}
                strokeWidth={2.5}
              />
            </Button>
          </MenuTooltip>
        );
      })}
      <LinkSelector editor={editor} />
    </>
  );
};
