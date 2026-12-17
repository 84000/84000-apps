import { MutedText } from '@eightyfourthousand/design-system/core';
import { cn } from '@eightyfourthousand/lib-utils';
import type { ReactNode } from 'react';
import type { ComparisonColumn, ComparisonItem } from './comparison-set';
import { ScriptText } from './ScriptText';

/** One grid track per column, from one to four. */
export const COLUMN_GRID = [
  '',
  'sm:grid-cols-1',
  'sm:grid-cols-2',
  'sm:grid-cols-3',
  'sm:grid-cols-4',
] as const;

/** Props for {@link ComparisonItemView}. */
export type ComparisonItemViewProps = {
  item: ComparisonItem;
  /** 1-based position in the set. */
  position: number;
  columns: ComparisonColumn[];
  /** A column's cell content; nothing for a column the item has no cell for. */
  cell: (column: ComparisonColumn) => ReactNode;
  /** Shown beside the item's label, e.g. that its texts are identical. */
  badge?: ReactNode;
  /** Shown below the cells. */
  footer?: ReactNode;
};

/**
 * One item: its label and note, its cells side by side in column order, each
 * under its column's label, and its fields.
 */
export const ComparisonItemView = ({
  item,
  position,
  columns,
  cell,
  badge,
  footer,
}: ComparisonItemViewProps) => (
  <article
    id={`item-${position}`}
    aria-label={`Item ${position}`}
    className="flex scroll-mt-2 flex-col gap-4 rounded-lg border bg-background p-3 sm:p-4"
  >
    <header className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
      <span className="tabular-nums text-darkgray">{position}</span>
      {item.label && (
        <span className="font-semibold">
          <ScriptText text={item.label} />
        </span>
      )}
      {badge}
      {item.note && (
        <MutedText className="w-full whitespace-pre-wrap">
          <ScriptText text={item.note} />
        </MutedText>
      )}
    </header>
    <div className={cn('grid gap-4 sm:gap-x-6', COLUMN_GRID[columns.length])}>
      {columns.map((column) => {
        const label = item.cells[column.id]?.label;
        return (
          <div
            key={column.id}
            className={cn(
              'flex min-w-0 flex-col gap-1',
              // Below sm, a column with no cell would leave its label alone.
              !item.cells[column.id] && 'hidden sm:flex',
            )}
          >
            <div
              aria-hidden
              className="text-xs font-semibold text-muted-foreground sm:hidden"
            >
              <ScriptText text={column.label} />
            </div>
            <div
              role="group"
              aria-label={column.label}
              className="flex min-w-0 flex-col gap-2"
            >
              {label && (
                <div className="text-xs font-semibold">
                  <ScriptText text={label} />
                </div>
              )}
              {cell(column)}
            </div>
          </div>
        );
      })}
    </div>
    {item.fields?.length ? (
      <dl className="grid grid-cols-[minmax(6rem,max-content)_1fr] gap-x-3 gap-y-1 border-t pt-3">
        {item.fields.map((field, index) => (
          <div key={index} className="contents">
            <dt className="text-muted-foreground">
              <ScriptText text={field.label} />
            </dt>
            <dd className="whitespace-pre-wrap break-words">
              <ScriptText text={field.value} />
            </dd>
          </div>
        ))}
      </dl>
    ) : null}
    {footer}
  </article>
);
