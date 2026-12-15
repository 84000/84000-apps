'use client';

import { useState } from 'react';
import type { BodyItemType } from '@eightyfourthousand/data-access';
import {
  Button,
  DialogContent,
  DialogDescription,
  DialogTitle,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@eightyfourthousand/design-system';
import { passageTypeName } from '../../../shared/types';

/** Changes a passage's type to another of `choices`. The label is kept. */
export const ChangePassageType = ({
  label,
  type,
  choices,
  onSave,
  close,
}: {
  label: string;
  type: string;
  choices: BodyItemType[];
  onSave: (type: BodyItemType) => void;
  close: () => void;
}) => {
  // A few stored types carry trailing whitespace.
  const current = type.trim();
  const [chosen, setChosen] = useState(current);

  return (
    <DialogContent className="sm:max-w-lg">
      <DialogTitle>Change Passage Type</DialogTitle>
      <DialogDescription>
        {`Choose a type for passage ${label}. Its label stays as it is.`}
      </DialogDescription>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          onSave(chosen as BodyItemType);
          close();
        }}
      >
        <Select value={chosen} onValueChange={setChosen}>
          <SelectTrigger aria-label="Passage type" className="mt-2 w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {choices.map((choice) => (
              <SelectItem key={choice} value={choice}>
                {passageTypeName(choice)}
                {choice === current && ' (current)'}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <div className="mt-4 flex justify-end gap-2">
          <Button variant="outline" type="button" onClick={close}>
            Cancel
          </Button>
          <Button
            variant="default"
            size="sm"
            type="submit"
            className="px-5"
            disabled={chosen === current}
          >
            Save
          </Button>
        </div>
      </form>
    </DialogContent>
  );
};
