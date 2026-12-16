'use client';

import type { ReusableName } from '@eightyfourthousand/data-access';
import {
  cn,
  removeDiacritics,
  removeSoftHyphens,
} from '@eightyfourthousand/lib-utils';
import { PlusIcon } from 'lucide-react';

import { tibetanScript } from '../shared/glossary/glossary-languages';
import { hasSameName, type NameGroup } from './glossary-entry-names';
import type { ReusableNames } from './useReusableNames';

/** Options listed at most; typing narrows the rest. */
export const SHOWN_NAME_OPTIONS = 8;

// Case, diacritics, soft hyphens and the a-chung's apostrophe aside.
const folded = (text: string) =>
  removeDiacritics(removeSoftHyphens(text.normalize('NFC')))
    .replace(/[’‘]/g, "'")
    .toLocaleLowerCase()
    .trim();

/**
 * The authority's names the group may add, narrowed to the typed text: not
 * a names row the entry uses, nor a text the group has.
 */
export const nameOptions = (
  group: NameGroup,
  names: readonly ReusableName[],
  typed: string,
  used: ReadonlySet<string>,
): ReusableName[] => {
  const wanted = folded(typed);
  return names.filter(
    (name) =>
      !used.has(name.uuid) &&
      !hasSameName(group, name) &&
      (!wanted ||
        folded(name.content).includes(wanted) ||
        (!!name.contentTransformed &&
          folded(name.contentTransformed).includes(wanted))),
  );
};

// Soft hyphens shown, so names that differ only by them can be told apart.
const shown = (text: string) =>
  text.split('\u00AD').flatMap((part, index) =>
    index
      ? [
          <span key={index} className="text-muted-foreground/60">
            -
          </span>,
          part,
        ]
      : [part],
  );

/**
 * The listbox of the add form's combobox: the authority's existing names to
 * pick instead of typing a new one, and the typed text as a new name.
 */
export const GlossaryNameOptions = ({
  read,
  options,
  more,
  listId,
  optionId,
  active,
  typed,
  exact,
  disabled,
  onPick,
  onAddNew,
}: {
  read: ReusableNames;
  /** The options shown. */
  options: readonly ReusableName[];
  /** How many more match than are shown. */
  more: number;
  listId: string;
  optionId: (index: number) => string;
  /** The option the keyboard is on, or -1. */
  active: number;
  typed: string;
  /** Whether the typed text is one of the authority's names. */
  exact: boolean;
  disabled: boolean;
  onPick: (name: ReusableName) => void;
  onAddNew: () => void;
}) => (
  <div className="flex flex-col gap-1" data-glossary-name-options="">
    {read.status === 'error' && (
      <p className="text-muted-foreground text-xs">
        The authority’s names could not be read. A name with the text of one of
        them still links it when saved.
      </p>
    )}
    {!!options.length && (
      <>
        <p className="text-muted-foreground text-xs" id={`${listId}-label`}>
          This authority’s names
        </p>
        <ul
          id={listId}
          role="listbox"
          aria-labelledby={`${listId}-label`}
          className="-mx-2 flex flex-col"
        >
          {options.map((name, index) => (
            <li
              key={name.uuid}
              id={optionId(index)}
              role="option"
              aria-selected={index === active}
              aria-disabled={disabled || undefined}
              // Keep the focus in the input.
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => !disabled && onPick(name)}
              className={cn(
                'hover:bg-muted flex cursor-pointer flex-wrap items-baseline gap-x-2 rounded-md px-2 py-1 text-sm',
                index === active && 'bg-muted',
                disabled && 'cursor-default opacity-60',
              )}
              data-reusable-name={name.uuid}
            >
              {tibetanScript(name) && (
                <span className="font-tibetan text-base">
                  {tibetanScript(name)}
                </span>
              )}
              <span className={name.language === 'en' ? '' : 'italic'}>
                {shown(name.content)}
              </span>
            </li>
          ))}
        </ul>
        {more > 0 && (
          <p className="text-muted-foreground text-xs">
            {more} more: type to narrow them.
          </p>
        )}
      </>
    )}
    {typed.trim() && !exact && (
      <button
        type="button"
        disabled={disabled}
        onClick={onAddNew}
        className="hover:bg-muted focus-visible:bg-muted -mx-2 flex cursor-pointer items-center gap-1.5 rounded-md px-2 py-1 text-left text-sm disabled:cursor-default disabled:opacity-60"
        data-glossary-name-add-new=""
      >
        <PlusIcon className="size-3.5" />
        Add “{typed.trim()}” as a new name
      </button>
    )}
  </div>
);
