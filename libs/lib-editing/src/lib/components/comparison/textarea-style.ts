import { cn } from '@eightyfourthousand/lib-utils';
import { hasTibetan } from './text-ranges';

/**
 * The design system's input look, for the view's text areas. A text area
 * holding Tibetan is set in the house Tibetan face, which cannot be applied
 * to Tibetan runs alone as it is elsewhere.
 */
export const textareaStyle = (value: string) =>
  cn(
    'border-input bg-background placeholder:text-muted-foreground w-full rounded-md border px-3 py-2 text-sm shadow-xs ring-offset-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 resize-y',
    hasTibetan(value) && 'font-tibetan text-base leading-8',
  );
