'use client';

import { cn } from '@eightyfourthousand/lib-utils';
import { Editor } from '@tiptap/core';
import { useEditorState } from '@tiptap/react';
import {
  Button,
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@eightyfourthousand/design-system';
import { LinkIcon } from 'lucide-react';
import { SelectorInputField } from './SelectorInputField';
import { MenuTooltip } from './MenuTooltip';

export const LinkSelector = ({ editor }: { editor: Editor }) => {
  const editorState = useEditorState({
    editor,
    selector: (instance) => ({
      isActive: instance.editor.isActive('link'),
    }),
  });

  return (
    <Popover>
      <MenuTooltip label="Link">
        <PopoverTrigger asChild>
          <Button
            variant="ghost"
            size="icon"
            aria-label="Link"
            className="rounded-none flex-shrink-0"
          >
            <LinkIcon
              className={cn(
                'size-4',
                editorState.isActive
                  ? 'text-foreground'
                  : 'text-muted-foreground',
              )}
              strokeWidth={2.5}
            />
          </Button>
        </PopoverTrigger>
      </MenuTooltip>
      <PopoverContent
        className="w-fit shadow-xl rounded-md border p-1"
        align="end"
        noPortal
      >
        <SelectorInputField
          editor={editor}
          type="link"
          attr="href"
          placeholder="Add link..."
          submitLabel="Apply link"
          removeLabel="Remove link"
          onSubmit={(value) => {
            if (value) {
              editor
                .chain()
                .focus()
                .extendMarkRange('link')
                .setLink({ href: value })
                .run();
            } else {
              editor.chain().focus().extendMarkRange('link').unsetLink().run();
            }
          }}
        />
      </PopoverContent>
    </Popover>
  );
};
