'use client';

import type { ReusableName } from '@eightyfourthousand/data-access';
import { removeDiacritics } from '@eightyfourthousand/lib-utils';
import { PlusIcon } from 'lucide-react';

import { tibetanScript } from '../shared/glossary/glossary-languages';
import { hasSameName, type NameGroup } from './glossary-entry-names';
import type { ReusableNames } from './useReusableNames';

/** Options listed at most; typing narrows the rest. */
const SHOWN = 8;

const folded = (text: string) =>
  removeDiacritics(text.normalize('NFC')).toLocaleLowerCase().trim();

/** The authority's names the group may add, narrowed to the typed text. */
export const nameOptions = (
  group: NameGroup,
  names: readonly ReusableName[],
  typed: string,
): ReusableName[] => {
  const wanted = folded(typed);
  return names.filter(
    (name) =>
      !hasSameName(group, name) &&
      (!wanted ||
        folded(name.content).includes(wanted) ||
        (!!name.contentTransformed &&
          folded(name.contentTransformed).includes(wanted))),
  );
};

/**
 * The authority's existing names in the group's language, to pick instead of
 * typing a new one, and the typed text as a new name.
 */
export const GlossaryNameOptions = ({
  group,
  read,
  typed,
  exact,
  disabled,
  onPick,
  onAddNew,
}: {
  group: NameGroup;
  read: ReusableNames;
  typed: string;
  /** Whether the typed text is one of the authority's names. */
  exact: boolean;
  disabled: boolean;
  onPick: (name: ReusableName) => void;
  onAddNew: () => void;
}) => {
  const options =
    read.status === 'read' ? nameOptions(group, read.names, typed) : [];
  const shown = options.slice(0, SHOWN);
  return (
    <div className="flex flex-col gap-1" data-glossary-name-options="">
      {read.status === 'error' && (
        <p className="text-muted-foreground text-xs">
          The authority’s names could not be read. A name with the text of one
          of them still links it when saved.
        </p>
      )}
      {!!shown.length && (
        <>
          <p className="text-muted-foreground text-xs">
            This authority’s names
          </p>
          <ul
            className="-mx-2 flex flex-col"
            aria-label="This authority’s names"
          >
            {shown.map((name) => (
              <li key={name.uuid}>
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => onPick(name)}
                  className="hover:bg-muted focus-visible:bg-muted flex w-full cursor-pointer flex-wrap items-baseline gap-x-2 rounded-md px-2 py-1 text-left text-sm disabled:cursor-default disabled:opacity-60"
                  data-reusable-name={name.uuid}
                >
                  {tibetanScript(name) && (
                    <span className="font-tibetan text-base">
                      {tibetanScript(name)}
                    </span>
                  )}
                  <span className={name.language === 'en' ? '' : 'italic'}>
                    {name.content}
                  </span>
                </button>
              </li>
            ))}
          </ul>
          {options.length > shown.length && (
            <p className="text-muted-foreground text-xs">
              {options.length - shown.length} more: type to narrow them.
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
};
