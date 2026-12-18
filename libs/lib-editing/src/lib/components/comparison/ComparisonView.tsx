import { Badge } from '@eightyfourthousand/design-system/core';
import { cn } from '@eightyfourthousand/lib-utils';
import { useEffect, useRef, useState } from 'react';
import {
  type ComparisonColumn,
  type ComparisonItem,
  type ComparisonSet,
  type FolioSource,
  isOptionsCell,
} from './comparison-set';
import { COLUMN_GRID, ComparisonItemView } from './ComparisonItemView';
import { ComparisonPager } from './ComparisonPager';
import { FolioCellContent } from './FolioCellContent';
import { type ItemDifferences, itemDifferences } from './item-differences';
import { OptionsList } from './OptionsList';
import { ScriptText } from './ScriptText';
import { TextCellContent } from './TextCellContent';
import { useFolioTexts } from './use-folio-texts';

/** How many items one page shows. */
const COMPARISON_PAGE_SIZE = 10;

/** Props for {@link ComparisonView}. */
export type ComparisonViewProps = {
  set: ComparisonSet;
  folioSource: FolioSource;
  className?: string;
};

/**
 * A comparison set, ten items a page: each item's cells side by side under
 * the column labels. Every field from the agent is shown as text.
 */
export const ComparisonView = ({
  set,
  folioSource,
  className,
}: ComparisonViewProps) => {
  const { title, columns, items } = set;
  const textOf = useFolioTexts(items, folioSource);
  const [page, setPage] = useState(0);
  // A new object per jump, so jumping to the item already shown scrolls too.
  const [target, setTarget] = useState<{ position: number }>();
  const body = useRef<HTMLDivElement>(null);

  // After a page change, show the item jumped to, or the page's top.
  useEffect(() => {
    const element = target
      ? body.current?.querySelector(`#item-${target.position}`)
      : undefined;
    if (element) element.scrollIntoView({ block: 'start' });
    else body.current?.scrollTo?.({ top: 0 });
  }, [page, target]);

  const cell =
    (item: ComparisonItem, differences?: ItemDifferences) =>
    (column: ComparisonColumn) => {
      const content = item.cells[column.id];
      if (isOptionsCell(content))
        return <OptionsList options={content.options} />;
      const text = textOf(content);
      if (!text) return null;
      return (
        <FolioCellContent text={text}>
          {(loaded) => (
            <TextCellContent
              text={loaded}
              marks={content && 'marks' in content ? content.marks : undefined}
              changes={
                differences?.identical === false
                  ? differences.changes[column.id]
                  : undefined
              }
            />
          )}
        </FolioCellContent>
      );
    };

  const start = page * COMPARISON_PAGE_SIZE;
  const shown = items.slice(start, start + COMPARISON_PAGE_SIZE);

  return (
    <div className={cn('flex min-h-0 flex-col bg-muted/30 text-sm', className)}>
      <header className="flex flex-col gap-2 border-b bg-background px-4 py-2">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <h1 className="me-auto font-semibold">
            {title ? <ScriptText text={title} /> : 'Comparison'}
          </h1>
          <ComparisonPager
            items={items}
            page={page}
            pageSize={COMPARISON_PAGE_SIZE}
            onPage={(next) => {
              setTarget(undefined);
              setPage(next);
            }}
            onJump={(position) => {
              setTarget({ position });
              setPage(Math.floor((position - 1) / COMPARISON_PAGE_SIZE));
            }}
          />
        </div>
        <div
          className={cn(
            'hidden gap-4 px-4 text-xs font-semibold text-muted-foreground sm:grid',
            COLUMN_GRID[columns.length],
          )}
        >
          {columns.map((column) => (
            <div key={column.id} className="min-w-0">
              <ScriptText text={column.label} />
            </div>
          ))}
        </div>
      </header>
      <div
        ref={body}
        className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-4"
      >
        {shown.map((item, index) => {
          const differences = itemDifferences(set.diff, item, textOf);
          return (
            <ComparisonItemView
              key={item.id}
              item={item}
              position={start + index + 1}
              columns={columns}
              cell={cell(item, differences)}
              badge={
                differences?.identical && (
                  <Badge variant="secondary">Identical</Badge>
                )
              }
            />
          );
        })}
      </div>
    </div>
  );
};
