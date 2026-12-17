import { Button } from '@eightyfourthousand/design-system/core';
import { cn } from '@eightyfourthousand/lib-utils';
import { useRef } from 'react';
import type { ComparisonOption } from './comparison-set';
import { OptionText } from './OptionText';

/** The user's choice in an options cell. */
export type OptionChoice = { option?: string; none?: boolean };

/** Props for {@link OptionChoices}. */
export type OptionChoicesProps = {
  options: ComparisonOption[];
  /** Groups the radios; unique in the view. */
  name: string;
  choice: OptionChoice;
  onChoose: (choice: OptionChoice) => void;
};

const OPTION_STYLE =
  'flex cursor-pointer gap-3 rounded-md border px-3 py-2 has-[:checked]:border-primary has-[:checked]:bg-muted';

/**
 * An options cell as choices: one option, or none of these, and a way to
 * clear the choice.
 */
export const OptionChoices = ({
  options,
  name,
  choice,
  onChoose,
}: OptionChoicesProps) => {
  const group = useRef<HTMLDivElement>(null);
  const chosen = choice.option !== undefined || choice.none === true;
  return (
    <div className="flex flex-col gap-2">
      <div
        ref={group}
        role="radiogroup"
        aria-label="Options"
        className="flex flex-col gap-2"
      >
        {options.map((option, index) => {
          const text = `${name}-text-${index}`;
          const note = option.note ? `${name}-note-${index}` : undefined;
          // Named by the label, or by the text when there is no label.
          const described = option.label
            ? [text, note].filter(Boolean).join(' ')
            : note;
          return (
            <label key={option.id} className={OPTION_STYLE}>
              <input
                type="radio"
                name={name}
                aria-label={option.label || undefined}
                aria-labelledby={option.label ? undefined : text}
                aria-describedby={described}
                className="mt-1 accent-primary"
                checked={choice.option === option.id}
                onChange={() => onChoose({ option: option.id })}
              />
              <OptionText option={option} textId={text} noteId={note} />
            </label>
          );
        })}
        <label className={cn(OPTION_STYLE, 'items-center')}>
          <input
            type="radio"
            name={name}
            className="accent-primary"
            checked={choice.none === true}
            onChange={() => onChoose({ none: true })}
          />
          <span>None of these</span>
        </label>
      </div>
      <Button
        variant="ghost"
        size="sm"
        className="self-start"
        disabled={!chosen}
        onClick={() => {
          onChoose({});
          group.current?.querySelector('input')?.focus();
        }}
      >
        Clear choice
      </Button>
    </div>
  );
};
