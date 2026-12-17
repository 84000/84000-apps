import { MutedText } from '@eightyfourthousand/design-system/core';
import { cn } from '@eightyfourthousand/lib-utils';

/** Where a send stands; `idle` again after any change. */
export type SendState = 'idle' | 'sending' | 'sent' | 'failed';

const STATUS: Record<SendState, string> = {
  idle: '',
  sending: 'Sending…',
  sent: 'Sent to Claude.',
  failed: 'Could not send to Claude. Your decisions are kept.',
};

/**
 * How the last send went. Always mounted, so it is announced; out of the
 * layout while idle, so it leaves no gap.
 */
export const SendStatus = ({ state }: { state: SendState }) => (
  <MutedText
    role="status"
    className={cn(
      'max-sm:basis-full max-sm:text-end',
      state === 'idle' && 'sr-only',
      state === 'failed' && 'text-destructive',
    )}
  >
    {STATUS[state]}
  </MutedText>
);
