import { Badge } from '@eightyfourthousand/design-system/core';
import { cn } from '@eightyfourthousand/lib-utils';
import { useEffect, useRef, useState } from 'react';
import { ActionToggles } from './ActionToggles';
import {
  type ComparisonDecisions,
  formatComparisonDecisions,
  type ItemDecision,
} from './comparison-decisions';
import {
  type ComparisonItem,
  type ComparisonSet,
  type FolioSource,
  isOptionsCell,
  isTextCell,
} from './comparison-set';
import { ComparisonCellView } from './ComparisonCellView';
import { COLUMN_GRID, ComparisonItemView } from './ComparisonItemView';
import { ComparisonPager } from './ComparisonPager';
import { DecisionsSendButton } from './DecisionsSendButton';
import { ItemCommentField } from './ItemCommentField';
import { itemDifferences } from './item-differences';
import { ScriptText } from './ScriptText';
import { type SendState, SendStatus } from './SendStatus';
import { SuggestionNote } from './SuggestionNote';
import { type CellText, useFolioTexts } from './use-folio-texts';

/** How many items one page shows. */
const COMPARISON_PAGE_SIZE = 10;

/** How long a send may take before it counts as failed. */
export const COMPARISON_SEND_TIMEOUT_MS = 15_000;

/**
 * Resolves `false` when `sent` has not settled within the send timeout. A
 * later reply is ignored: the user may send again, which can repeat it.
 */
const withinSendTimeout = (sent: Promise<boolean>) => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<boolean>((resolve) => {
    timer = setTimeout(() => resolve(false), COMPARISON_SEND_TIMEOUT_MS);
  });
  return Promise.race([sent.catch(() => false), timeout]).finally(() =>
    clearTimeout(timer),
  );
};

/** Props for {@link ComparisonView}. */
export type ComparisonViewProps = {
  set: ComparisonSet;
  folioSource: FolioSource;
  /**
   * Posts the decisions message (see `formatComparisonDecisions`) to the
   * conversation; resolves `true` when it was accepted.
   */
  onSend: (message: string) => Promise<boolean>;
  className?: string;
};

const optionsOf = (item: ComparisonItem) =>
  Object.values(item.cells).find(isOptionsCell)?.options ?? [];

/**
 * A comparison set, ten items a page: each item's cells side by side under
 * the column labels, where the user chooses options, picks actions, edits
 * text and comments, then sends the decisions. Every field from the agent is
 * shown as text. Decisions live only as long as the view.
 */
export const ComparisonView = ({
  set,
  folioSource,
  onSend,
  className,
}: ComparisonViewProps) => {
  const { title, columns, items, actions = [], editable = [] } = set;
  const textOf = useFolioTexts(items, folioSource);
  const [page, setPage] = useState(0);
  // A new object per jump, so jumping to the item already shown scrolls too.
  const [target, setTarget] = useState<{ position: number }>();
  const [decisions, setDecisions] = useState<ComparisonDecisions>({});
  const [sendState, setSendState] = useState<SendState>('idle');
  // Counts sends, so text boxes left open close as if saved.
  const [sends, setSends] = useState(0);
  // The decisions a pending send carries; a later change makes its outcome stale.
  const current = useRef(decisions);
  const body = useRef<HTMLDivElement>(null);

  // After a page change, show the item jumped to, or the page's top.
  useEffect(() => {
    const element = target
      ? body.current?.querySelector(`#item-${target.position}`)
      : undefined;
    if (element) element.scrollIntoView({ block: 'start' });
    else body.current?.scrollTo?.({ top: 0 });
  }, [page, target]);

  const decide = (id: string, change: Partial<ItemDecision>) => {
    const latest = current.current;
    const next = { ...latest, [id]: { ...latest[id], ...change } };
    current.current = next;
    setDecisions(next);
    setSendState('idle');
  };

  const send = async () => {
    const sending = decisions;
    setSends((count) => count + 1);
    setSendState('sending');
    const sent = await withinSendTimeout(
      onSend(formatComparisonDecisions(set, sending)),
    );
    if (current.current === sending) setSendState(sent ? 'sent' : 'failed');
  };

  const accept = (item: ComparisonItem) => {
    const { action, option } = item.suggestion ?? {};
    decide(item.id, {
      ...(action !== undefined ? { action } : {}),
      ...(option !== undefined ? { option, none: undefined } : {}),
    });
  };

  const start = page * COMPARISON_PAGE_SIZE;
  const shown = items.slice(start, start + COMPARISON_PAGE_SIZE);

  return (
    <div className={cn('flex min-h-0 flex-col bg-muted/30 text-sm', className)}>
      <header className="flex flex-col gap-2 border-b bg-background px-4 py-2">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <h1 className="me-auto text-base font-semibold">
            {title ? <ScriptText text={title} /> : 'Comparison'}
          </h1>
          <div className="ms-auto flex w-full flex-wrap items-center justify-end gap-x-4 gap-y-2 sm:w-auto">
            <SendStatus state={sendState} />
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
            <DecisionsSendButton state={sendState} onSend={() => void send()} />
          </div>
        </div>
        <div
          className={cn(
            'hidden gap-x-6 px-4 text-xs font-semibold text-darkgray sm:grid',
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
        className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-3 sm:p-4"
      >
        {shown.map((item, index) => {
          const position = start + index + 1;
          const decision = decisions[item.id] ?? {};
          // Differences are marked against the text the cell shows.
          const differences = itemDifferences(
            set.diff,
            (id): CellText | undefined => {
              const cell = item.cells[id];
              const edit =
                editable.includes(id) && isTextCell(cell)
                  ? decision.textEdits?.[id]
                  : undefined;
              return edit !== undefined
                ? { status: 'text', text: edit }
                : textOf(cell);
            },
          );
          return (
            <ComparisonItemView
              key={item.id}
              item={item}
              position={position}
              columns={columns}
              cell={(column) => (
                <ComparisonCellView
                  column={column}
                  cell={item.cells[column.id]}
                  text={textOf(item.cells[column.id])}
                  editable={editable.includes(column.id)}
                  changes={
                    differences?.identical === false
                      ? differences.changes[column.id]
                      : undefined
                  }
                  name={`options-${position}`}
                  decision={decision}
                  onDecide={(change) => decide(item.id, change)}
                  sends={sends}
                />
              )}
              badge={
                differences?.identical && (
                  <Badge variant="outline">Identical</Badge>
                )
              }
              footer={
                <>
                  {(item.suggestion || actions.length > 0) && (
                    <div className="flex flex-col gap-2">
                      {item.suggestion && (
                        <SuggestionNote
                          suggestion={item.suggestion}
                          actions={actions}
                          options={optionsOf(item)}
                          onAccept={() => accept(item)}
                        />
                      )}
                      {actions.length > 0 && (
                        <ActionToggles
                          actions={actions}
                          action={decision.action}
                          onPick={(action) => decide(item.id, { action })}
                        />
                      )}
                    </div>
                  )}
                  <ItemCommentField
                    comment={decision.comment}
                    onChange={(comment) => decide(item.id, { comment })}
                  />
                </>
              }
            />
          );
        })}
      </div>
    </div>
  );
};
