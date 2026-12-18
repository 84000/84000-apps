'use client';

import { cn } from '@eightyfourthousand/lib-utils';
import { Editor } from '@tiptap/core';
import { useEditorState } from '@tiptap/react';
import { Button } from '@eightyfourthousand/design-system';
import { ArrowUpToLineIcon, IndentIcon } from 'lucide-react';
import { isParameterAnnotationActive } from '../../extensions/parameterAnnotation';
import { MenuTooltip } from './MenuTooltip';

interface SelectorResult {
  hasIndent: boolean;
  hasLeadingSpace: boolean;
}

const items = [
  {
    label: 'Leading space',
    icon: ArrowUpToLineIcon,
    onClick: (editor: Editor) => {
      editor.chain().focus().toggleLeadingSpace().run();
    },
    isActive: (state: { hasLeadingSpace: boolean }) => state.hasLeadingSpace,
  },
  {
    label: 'Indent',
    icon: IndentIcon,
    onClick: (editor: Editor) => {
      editor.chain().focus().toggleIndent().run();
    },
    isActive: (state: { hasIndent: boolean }) => state.hasIndent,
  },
];

export const ParagraphButtons = ({ editor }: { editor: Editor }) => {
  const editorState = useEditorState<SelectorResult>({
    editor,
    selector: (instance) => {
      // isActive with an attributes-only argument checks whichever block type
      // holds the cursor (paragraph, heading, lineGroup, blockquote, list), so
      // the toggles light up on every host type — not just paragraphs. This
      // mirrors the check inside toggleLeadingSpace/toggleIndent, keeping the
      // button state and the commands in sync.
      const atts = {
        hasIndent: isParameterAnnotationActive(instance.editor, 'indent'),
        hasLeadingSpace: isParameterAnnotationActive(
          instance.editor,
          'leadingSpace',
        ),
      };
      return atts;
    },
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
              className={cn(
                'rounded-none flex-shrink-0',
                item.isActive(editorState)
                  ? 'text-foreground'
                  : 'text-muted-foreground',
              )}
              onClick={() => {
                item.onClick(editor);
              }}
            >
              <item.icon className={cn('size-4')} strokeWidth={2.5} />
            </Button>
          </MenuTooltip>
        );
      })}
    </>
  );
};
