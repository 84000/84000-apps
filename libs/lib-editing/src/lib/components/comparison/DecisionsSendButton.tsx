import { Button } from '@eightyfourthousand/design-system/core';
import type { SendState } from './SendStatus';

/** Sends the decisions to the conversation; see `SendStatus` for how it went. */
export const DecisionsSendButton = ({
  state,
  onSend,
}: {
  state: SendState;
  onSend: () => void;
}) => (
  <Button
    className="w-full sm:w-auto"
    disabled={state === 'sending'}
    onClick={onSend}
  >
    Send to Claude
  </Button>
);
