'use client';

import { useId, useRef, useState, type KeyboardEvent } from 'react';
import type { ReusableName } from '@eightyfourthousand/data-access';
import {
  Button,
  Popover,
  PopoverAnchor,
  PopoverContent,
} from '@eightyfourthousand/design-system';
import { cn } from '@eightyfourthousand/lib-utils';
import { CheckIcon, XIcon } from 'lucide-react';

import {
  groupTitle,
  hasSameName,
  type NameGroup,
  type PanelName,
} from './glossary-entry-names';
import {
  GlossaryNameOptions,
  nameOptions,
  SHOWN_NAME_OPTIONS,
} from './GlossaryNameOptions';
import { readTibetan } from './tibetan-entry';
import { useReusableNames } from './useReusableNames';

const TIBETAN = 'Bo-Ltn';

/** A name's text as entered: Tibetan as Wylie and script. */
export type EnteredName = {
  content: string;
  contentTransformed: string | null;
};

/**
 * The text of a name being added or edited. A Tibetan name is entered as
 * script or Wylie, the other shown as it is generated. Adding a name offers
 * the authority's existing names in the group's language to pick instead.
 */
export const GlossaryNameForm = ({
  group,
  name,
  authorityUuid,
  usedNameUuids,
  disabled,
  onSubmit,
  onPick,
  onCancel,
}: {
  group: NameGroup;
  /** The name being edited, or none to add one. */
  name?: PanelName;
  /** The entry's authority, whose names an added name may reuse. */
  authorityUuid: string;
  /** Names rows the entry uses, which are not offered. */
  usedNameUuids: ReadonlySet<string>;
  disabled: boolean;
  onSubmit: (entered: EnteredName, warnings: string[]) => void;
  /** Adds an existing name of the authority. */
  onPick?: (name: ReusableName) => void;
  onCancel: () => void;
}) => {
  const tibetan = group.language === TIBETAN;
  const [text, setText] = useState(
    (tibetan ? (name?.contentTransformed ?? name?.content) : name?.content) ??
      '',
  );
  const [refused, setRefused] = useState<string | null>(null);
  const id = useId();
  const trimmed = text.trim();
  const converted = tibetan && trimmed ? readTibetan(trimmed) : null;
  const entered: EnteredName = converted
    ? { content: converted.wylie, contentTransformed: converted.script }
    : { content: trimmed, contentTransformed: null };
  const offering = !name && !!onPick;
  const reusable = useReusableNames(authorityUuid, group.language, offering);
  const matching =
    offering && reusable.status === 'read'
      ? nameOptions(group, reusable.names, text, usedNameUuids)
      : [];
  const options = matching.slice(0, SHOWN_NAME_OPTIONS);
  // The option the arrow keys are on, or -1.
  const [active, setActive] = useState(-1);
  const listId = `${id}-options`;
  const optionId = (index: number) => `${id}-option-${index}`;
  const exact =
    reusable.status === 'read' &&
    reusable.names.some(
      (n) => n.content.normalize('NFC') === entered.content.normalize('NFC'),
    );

  const input = useRef<HTMLInputElement>(null);
  // Closed by a click elsewhere, until the text changes.
  const [dismissed, setDismissed] = useState(false);
  const open =
    offering &&
    !dismissed &&
    reusable.status !== 'reading' &&
    (options.length > 0 || (!!trimmed && !exact));

  const submit = () => {
    if (!trimmed || (tibetan && !converted?.wylie.trim())) {
      setRefused('Enter the name first.');
      return;
    }
    if (converted?.refusal) {
      setRefused(converted.refusal);
      return;
    }
    if (hasSameName(group, entered, name)) {
      setRefused(`This group already has “${trimmed}”.`);
      return;
    }
    onSubmit(entered, converted?.warnings ?? []);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown' && options.length) {
      event.preventDefault();
      // The first press only reopens a closed dropdown.
      if (dismissed) setDismissed(false);
      else setActive((at) => Math.min(at + 1, options.length - 1));
    } else if (event.key === 'ArrowUp' && options.length) {
      event.preventDefault();
      setActive((at) => Math.max(at - 1, -1));
    } else if (event.key === 'Enter') {
      event.preventDefault();
      if (open && options[active]) onPick?.(options[active]);
      else submit();
    } else if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      onCancel();
    }
  };

  return (
    <div className="flex flex-col gap-1.5" data-glossary-name-form="">
      <div className="flex items-center gap-2">
        <Popover open={open}>
          <PopoverAnchor asChild>
            {/* Not the design system's Input, whose debounce Enter could outrun. */}
            <input
              ref={input}
              id={id}
              value={text}
              autoFocus
              disabled={disabled}
              aria-label={
                tibetan
                  ? 'Tibetan name in script or Wylie'
                  : `${name ? 'Edit' : 'New'} ${groupTitle(group)} name`
              }
              placeholder={tibetan ? 'Tibetan script or Wylie' : 'Name'}
              {...(offering && {
                role: 'combobox',
                'aria-autocomplete': 'list' as const,
                'aria-expanded': open && options.length > 0,
                'aria-controls': open && options.length ? listId : undefined,
                'aria-activedescendant':
                  open && active >= 0 && options[active]
                    ? optionId(active)
                    : undefined,
              })}
              className={cn(
                'border-input bg-background placeholder:text-muted-foreground flex h-10 w-full rounded-md border px-3 text-sm focus-visible:outline-none disabled:opacity-50',
                converted?.typed === 'script' && 'font-tibetan text-base',
              )}
              onChange={(event) => {
                setText(event.target.value);
                setRefused(null);
                setActive(-1);
                setDismissed(false);
              }}
              onKeyDown={onKeyDown}
            />
          </PopoverAnchor>
          <PopoverContent
            align="start"
            className="w-(--radix-popover-trigger-width) p-1"
            onOpenAutoFocus={(event) => event.preventDefault()}
            onInteractOutside={(event) => {
              if (!input.current?.contains(event.target as Node)) {
                setDismissed(true);
              }
            }}
          >
            <GlossaryNameOptions
              options={options}
              more={matching.length - options.length}
              listId={listId}
              optionId={optionId}
              active={active}
              typed={text}
              exact={exact}
              disabled={disabled}
              onPick={(picked) => onPick?.(picked)}
              onAddNew={submit}
            />
          </PopoverContent>
        </Popover>
        <Button
          size="icon"
          variant="ghost"
          aria-label={name ? 'Save' : 'Add'}
          disabled={disabled}
          onClick={submit}
        >
          <CheckIcon className="text-success" />
        </Button>
        <Button
          size="icon"
          variant="ghost"
          aria-label="Cancel"
          onClick={onCancel}
        >
          <XIcon />
        </Button>
      </div>
      {converted?.typed === 'script' && (
        <p className="text-sm" data-glossary-name-wylie="">
          <span className="text-muted-foreground text-xs">Wylie </span>
          <span className="italic">{converted.wylie}</span>
        </p>
      )}
      {converted?.typed === 'wylie' && !converted.refusal && (
        <p className="text-sm" data-glossary-name-script="">
          <span className="text-muted-foreground text-xs">Script </span>
          <span className="font-tibetan text-base">{converted.script}</span>
        </p>
      )}
      {converted && <NameWarnings warnings={converted.warnings} />}
      {offering && reusable.status === 'error' && (
        <p
          className="text-muted-foreground text-xs"
          data-glossary-name-options-error=""
        >
          The authority’s names could not be read. A name with the text of one
          of them still links it when saved.
        </p>
      )}
      {refused && (
        <p role="alert" className="text-destructive text-xs">
          {refused}
        </p>
      )}
    </div>
  );
};

/** Warnings about entered Tibetan script. */
export const NameWarnings = ({ warnings }: { warnings: string[] }) =>
  warnings.length ? (
    <ul
      className="text-xs text-amber-700 dark:text-amber-400"
      data-glossary-name-warnings=""
    >
      {warnings.map((warning) => (
        <li key={warning}>{warning}</li>
      ))}
    </ul>
  ) : null;
