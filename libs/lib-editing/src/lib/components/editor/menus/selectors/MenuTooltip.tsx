'use client';

import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@eightyfourthousand/design-system';
import type { ReactElement } from 'react';

/**
 * Wraps a bubble-menu button (or its popover trigger) in the design system's
 * tooltip without style overrides.
 */
export const MenuTooltip = ({
  label,
  children,
}: {
  label: string;
  children: ReactElement;
}) => (
  <Tooltip>
    <TooltipTrigger asChild>{children}</TooltipTrigger>
    <TooltipContent>{label}</TooltipContent>
  </Tooltip>
);
