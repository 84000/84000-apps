import { Button, MutedText } from '@eightyfourthousand/design-system/core';
import { cn } from '@eightyfourthousand/lib-utils';

/** Where a send stands; `idle` again after any change. */
export type SendState = 'idle' | 'sending' | 'sent' | 'failed';

const STATUS: Record<SendState, string> = {
  idle: '',
  sending: 'Sending…',
  sent: 'Sent to Claude.',
  failed: 'Could not send to Claude. Your decisions are kept.',
};

/** Sends the decisions to the conversation and says how it went. */
export const DecisionsSendButton = ({
  state,
  onSend,
}: {
  state: SendState;
  onSend: () => void;
}) => (
  <div className="flex items-center gap-2">
    <MutedText
      role="status"
      className={cn(state === 'failed' && 'text-destructive')}
    >
      {STATUS[state]}
    </MutedText>
    <Button size="sm" disabled={state === 'sending'} onClick={onSend}>
      Send to Claude
    </Button>
  </div>
);
