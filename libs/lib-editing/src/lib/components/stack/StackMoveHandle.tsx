'use client';

import { GripVerticalIcon } from 'lucide-react';
import {
  Button,
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@eightyfourthousand/design-system';

/**
 * A row's handle for moving it, drawn in the content column's left padding
 * and shown while the row is hovered or the handle focused. The stack's drag
 * hook handles its presses and keys. Carries its own tooltip provider, as a
 * row can be drawn outside any host's.
 */
export const StackMoveHandle = ({
  uuid,
  label,
}: {
  uuid: string;
  label: string;
}) => (
  <TooltipProvider>
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label={label ? `Move passage ${label}` : 'Move passage'}
          aria-description="Space to pick it up, the arrow keys to move it, Space to drop it"
          data-move-handle={uuid}
          contentEditable={false}
          className="absolute left-0 top-0.5 z-10 size-6 cursor-grab touch-none text-muted-foreground opacity-0 transition-opacity focus-visible:opacity-100 group-hover/row:opacity-100 @c/sidebar:-left-1"
        >
          <GripVerticalIcon />
        </Button>
      </TooltipTrigger>
      <TooltipContent side="left">Move passage</TooltipContent>
    </Tooltip>
  </TooltipProvider>
);
