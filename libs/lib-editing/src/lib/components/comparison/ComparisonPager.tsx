import {
  Button,
  MutedText,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@eightyfourthousand/design-system/core';
import { ChevronLeftIcon, ChevronRightIcon } from 'lucide-react';
import type { ComparisonItem } from './comparison-set';
import { ScriptText } from './ScriptText';

/** Props for {@link ComparisonPager}. */
export type ComparisonPagerProps = {
  items: ComparisonItem[];
  page: number;
  pageSize: number;
  onPage: (page: number) => void;
  /** Called with a 1-based item position. */
  onJump: (position: number) => void;
};

/** How an item is listed in the jump list: its number and label. */
const itemOptionLabel = (item: ComparisonItem, position: number) =>
  item.label ? `${position} · ${item.label}` : `${position}`;

/** Previous and next, the position (`11–20 of 37`), and a jump list. */
export const ComparisonPager = ({
  items,
  page,
  pageSize,
  onPage,
  onJump,
}: ComparisonPagerProps) => {
  const total = items.length;
  const first = page * pageSize + 1;
  const last = Math.min(total, first + pageSize - 1);
  const pages = Math.ceil(total / pageSize);

  return (
    <nav
      aria-label="Pages"
      className="flex w-full items-center gap-2 sm:w-auto"
    >
      <Button
        variant="outline"
        size="icon"
        aria-label="Previous page"
        disabled={page === 0}
        onClick={() => onPage(page - 1)}
      >
        <ChevronLeftIcon />
      </Button>
      <MutedText className="min-w-24 text-center tabular-nums">
        {first}–{last} of {total}
      </MutedText>
      <Button
        variant="outline"
        size="icon"
        aria-label="Next page"
        disabled={page >= pages - 1}
        onClick={() => onPage(page + 1)}
      >
        <ChevronRightIcon />
      </Button>
      <Select value="" onValueChange={(value) => onJump(Number(value))}>
        <SelectTrigger
          size="sm"
          aria-label="Go to item"
          className="flex-1 sm:w-48 sm:flex-none"
        >
          <SelectValue placeholder="Go to item" />
        </SelectTrigger>
        <SelectContent>
          {items.map((item, index) => (
            <SelectItem key={item.id} value={String(index + 1)}>
              <ScriptText text={itemOptionLabel(item, index + 1)} />
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </nav>
  );
};
