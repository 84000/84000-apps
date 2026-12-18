import { cn } from '@eightyfourthousand/lib-utils';
import { CheckIcon } from 'lucide-react';

/** Where a send stands; `idle` again after any change. */
export type SendState = 'idle' | 'sending' | 'sent' | 'failed';

/**
 * How the last send went. Always mounted, so it is announced; out of the
 * layout while idle, so it leaves no gap.
 */
export const SendStatus = ({ state }: { state: SendState }) => (
  <p
    role="status"
    className={cn(
      'text-sm max-sm:order-last max-sm:basis-full max-sm:text-center',
      state === 'idle' && 'sr-only',
      state === 'failed' && 'text-error',
    )}
  >
    {state === 'sending' && (
      <span className="text-muted-foreground">Sending…</span>
    )}
    {state === 'sent' && (
      <span className="inline-flex items-center gap-1">
        <CheckIcon aria-hidden className="size-4 text-success" />
        Sent to Claude.
      </span>
    )}
    {state === 'failed' && 'Could not send to Claude. Your decisions are kept.'}
  </p>
);
