import { Label } from '@eightyfourthousand/design-system/core';
import { useId } from 'react';
import { textareaStyle } from './textarea-style';

/** An item's comment for the agent. */
export const ItemCommentField = ({
  comment,
  onChange,
}: {
  comment?: string;
  onChange: (comment: string) => void;
}) => {
  const id = useId();
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id} className="text-xs font-semibold">
        Comment
      </Label>
      <textarea
        id={id}
        rows={2}
        className={textareaStyle(comment ?? '')}
        placeholder="A note for the agent on this item"
        value={comment ?? ''}
        onChange={(event) => onChange(event.target.value)}
      />
    </div>
  );
};
