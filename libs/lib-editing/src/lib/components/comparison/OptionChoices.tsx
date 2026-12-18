import { Button } from '@eightyfourthousand/design-system/core';
import { cn } from '@eightyfourthousand/lib-utils';
import { type ReactNode, useRef } from 'react';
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
  /**
   * Shown in place of the chosen option's label and text, e.g. to edit the
   * text; given the label to place.
   */
  chosenText?: (option: ComparisonOption, label: ReactNode) => ReactNode;
};

const OPTION_STYLE =
  'flex cursor-pointer gap-3 rounded-md border px-3 py-2 ring-offset-background not-has-[:checked]:hover:bg-muted/50 has-[:checked]:border-primary has-[:checked]:bg-muted has-[:checked]:ring-1 has-[:checked]:ring-primary has-[input:focus-visible]:ring-2 has-[input:focus-visible]:ring-ring has-[input:focus-visible]:ring-offset-2';

/** A radio the size of one line, on the first line; the card shows focus. */
const RADIO_STYLE = 'size-4 shrink-0 accent-primary focus-visible:outline-none';

/**
 * An options cell as choices: one option, or none of these, and a way to
 * clear the choice.
 */
export const OptionChoices = ({
  options,
  name,
  choice,
  onChoose,
  chosenText,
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
          // Named by the label, or by the text when there is no label;
          // described by the text unless it stands in for editing controls.
          const editing = choice.option === option.id && chosenText;
          const described =
            option.label && !editing
              ? [text, note].filter(Boolean).join(' ')
              : note;
          return (
            <label key={option.id} className={OPTION_STYLE}>
              <input
                type="radio"
                name={name}
                aria-label={option.label || option.text}
                aria-describedby={described}
                className={cn(
                  RADIO_STYLE,
                  'self-start',
                  !option.label && 'mt-0.5',
                )}
                checked={choice.option === option.id}
                onChange={() => onChoose({ option: option.id })}
              />
              <OptionText option={option} textId={text} noteId={note}>
                {editing ? (label) => editing(option, label) : undefined}
              </OptionText>
            </label>
          );
        })}
        <label className={cn(OPTION_STYLE, 'items-center')}>
          <input
            type="radio"
            name={name}
            className={RADIO_STYLE}
            checked={choice.none === true}
            onChange={() => onChoose({ none: true })}
          />
          <span>None of these</span>
        </label>
      </div>
      <Button
        variant="ghost"
        size="xs"
        className="-ms-2.5 self-start"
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
