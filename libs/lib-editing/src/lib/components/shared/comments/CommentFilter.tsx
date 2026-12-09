'use client';

import {
  MAX_COMMENT_TAG_LENGTH,
  normalizeCommentTag,
} from '@eightyfourthousand/data-access';
import {
  Badge,
  Button,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@eightyfourthousand/design-system';
import { EyeOffIcon, FilterIcon, XIcon } from 'lucide-react';
import { useState } from 'react';

/** The panel's tag filter: only threads carrying the tag, or all but those. */
export type TagFilter = { tag: string; mode: 'only' | 'hide' };

const MODE_LABELS: Record<TagFilter['mode'], string> = {
  only: 'Only',
  hide: 'Hide',
};

/**
 * The comments panel's one tag filter. Collapsed to an icon until opened, then
 * a full-width row choosing the mode and the tag; once applied, a badge that
 * names it and clears it.
 */
export const CommentFilter = ({
  filter,
  suggestions,
  onChange,
}: {
  filter?: TagFilter;
  /** Tags a click away: those in the work, and the usual ones. */
  suggestions: readonly string[];
  onChange: (filter?: TagFilter) => void;
}) => {
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<TagFilter['mode']>('only');
  const [value, setValue] = useState('');

  const close = () => {
    setOpen(false);
    setMode('only');
    setValue('');
  };

  const apply = (raw: string) => {
    const tag = normalizeCommentTag(raw);
    close();
    if (tag) onChange({ tag, mode });
  };

  if (filter) {
    const Icon = filter.mode === 'hide' ? EyeOffIcon : FilterIcon;
    return (
      <Badge
        variant="secondary"
        data-comment-filter={filter.tag}
        data-comment-filter-mode={filter.mode}
        className="gap-1 px-1.5 py-0 text-[10px] font-medium"
      >
        <Icon className="size-2.5" aria-hidden />
        {filter.mode === 'hide' ? 'Hidden' : 'Only'}: {filter.tag}
        <button
          type="button"
          aria-label={`Clear ${filter.tag} filter`}
          className="text-muted-foreground hover:text-foreground cursor-pointer"
          onClick={() => onChange(undefined)}
        >
          <XIcon className="size-2.5" />
        </button>
      </Badge>
    );
  }

  if (!open) {
    return (
      <Button
        size="xs"
        variant="ghost"
        aria-label="Filter by tag"
        title="Filter by tag"
        className="px-1.5 text-muted-foreground"
        onClick={() => setOpen(true)}
      >
        <FilterIcon className="size-3.5" />
      </Button>
    );
  }

  return (
    <div className="basis-full flex items-center gap-1 flex-wrap pt-1">
      <Select
        value={mode}
        onValueChange={(next) => setMode(next as TagFilter['mode'])}
      >
        <SelectTrigger
          aria-label="Filter mode"
          className="h-6 w-20 px-2 text-[11px]"
        >
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {(['only', 'hide'] as const).map((each) => (
            <SelectItem key={each} value={each} className="text-xs">
              {MODE_LABELS[each]}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <Input
        autoFocus
        aria-label="Filter tag"
        placeholder={mode === 'hide' ? 'Tag to hide' : 'Tag to show'}
        maxLength={MAX_COMMENT_TAG_LENGTH}
        className="h-6 w-28 px-2 text-[11px]"
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            // The input's own value: this Input reports changes a render late.
            apply(e.currentTarget.value);
          } else if (e.key === 'Escape') {
            close();
          }
        }}
      />
      <Button
        size="xs"
        variant="ghost"
        aria-label="Cancel"
        className="ms-auto px-1.5 text-muted-foreground"
        onClick={close}
      >
        <XIcon className="size-3.5" />
      </Button>
      {suggestions.length > 0 && (
        <div className="basis-full flex items-center gap-1 flex-wrap">
          {suggestions.map((tag) => (
            <Button
              key={tag}
              size="xs"
              variant="outline"
              className="h-5 px-1.5 text-[10px]"
              // Keeps the input from blurring before the click lands.
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => apply(tag)}
            >
              {tag}
            </Button>
          ))}
        </div>
      )}
    </div>
  );
};
