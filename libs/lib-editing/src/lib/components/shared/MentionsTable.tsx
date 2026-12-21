'use client';

import {
  Button,
  DataTable,
  DataTableColumn,
  DebounceLevel,
  FuzzyGlobalFilter,
  MutedText,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  SortableHeader,
  Tooltip,
  TooltipCell,
  TooltipContent,
  TooltipTrigger,
} from '@eightyfourthousand/design-system';
import {
  createGraphQLClient,
  getTaggedCommentWorks,
  type TaggedCommentWorkEntry,
} from '@eightyfourthousand/client-graphql';
import type {
  InvalidLink,
  InvalidLinksResponse,
  TargetPublishedResponse,
  Work,
} from '@eightyfourthousand/data-access';
import { compareToh } from '@eightyfourthousand/lib-utils';
import { Cell, Row } from '@tanstack/react-table';
import { LoaderCircleIcon, RotateCwIcon } from 'lucide-react';
import { usePathname, useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { COMMENT_TAG_PARAM, PENDING_TAG } from './comments/tags';
import { InvalidLinksDialog } from './InvalidLinksDialog';
import {
  MENTION_FILTER_LABELS,
  MENTION_FILTERS,
  invalidLinksByWork,
  matchesMentionFilter,
  mentionWorkRows,
  type MentionFilter,
  type MentionWorkRow,
} from './mention-works';

const SIZE_FOR_COL: { [key: string]: number } = {
  title: 52,
  toh: 12,
  pending: 12,
  targetPublished: 12,
  invalid: 12,
};

const TARGET_PUBLISHED_URL = '/api/mentions/target-published';
const INVALID_LINKS_URL = '/api/mentions/invalid-links';

/** What the table says when nothing passes the filter, by filter. */
const TABLE_NAMES: Record<MentionFilter, string> = {
  all: 'works',
  'target-published': 'works with target published',
  invalid: 'works with invalid links',
};

const MentionsHeader = SortableHeader<MentionWorkRow>;

/** A count still being read, or a dash when the read failed. */
const Pending = ({ failed, label }: { failed: boolean; label: string }) =>
  failed ? (
    <MutedText title="Could not be read">—</MutedText>
  ) : (
    <LoaderCircleIcon
      aria-label={label}
      className="size-4 animate-spin text-muted-foreground"
    />
  );

const readJson = async <T,>(url: string): Promise<T | null> => {
  try {
    const response = await fetch(url, { cache: 'no-store' });
    if (!response.ok) {
      console.error(`Error reading ${url}: ${response.status}`);
      return null;
    }
    return (await response.json()) as T;
  } catch (error) {
    console.error(`Error reading ${url}:`, error);
    return null;
  }
};

/** Sorts a count that may not be in yet below every known count. */
const byCount =
  (key: 'pending' | 'targetPublished' | 'invalid') =>
  (a: Row<MentionWorkRow>, b: Row<MentionWorkRow>) =>
    (a.original[key] ?? -1) - (b.original[key] ?? -1);

/**
 * Works with pending comments or invalid links, gathered from across the
 * library: how many comments are pending, how many of those point at a work
 * that is now published, and how many links point at nothing. A row opens the
 * work with its comments panel filtered to pending; the invalid-link count
 * opens a list of those links.
 */
export const MentionsTable = ({ works }: { works: Work[] }) => {
  const router = useRouter();
  const pathname = usePathname();
  const client = useMemo(() => createGraphQLClient(), []);
  const [tagged, setTagged] = useState<TaggedCommentWorkEntry[]>([]);
  const [targetPublished, setTargetPublished] = useState<Record<
    string,
    number
  > | null>(null);
  const [targetFailed, setTargetFailed] = useState(false);
  const [loading, setLoading] = useState(true);
  const [invalid, setInvalid] = useState<InvalidLinksResponse | null>(null);
  const [checking, setChecking] = useState(true);
  const [checkFailed, setCheckFailed] = useState(false);
  const [filter, setFilter] = useState<MentionFilter>('all');
  const [open, setOpen] = useState<MentionWorkRow | null>(null);

  useEffect(() => {
    let current = true;

    (async () => {
      const read = await getTaggedCommentWorks({ client, tag: PENDING_TAG });
      if (!current) return;
      setTagged(read);
      setLoading(false);
    })();

    (async () => {
      const read =
        await readJson<TargetPublishedResponse>(TARGET_PUBLISHED_URL);
      if (!current) return;
      setTargetFailed(!read);
      setTargetPublished(read?.counts ?? null);
    })();

    return () => {
      current = false;
    };
  }, [client]);

  const showCheck = useCallback((report: InvalidLinksResponse | null) => {
    setCheckFailed(!report);
    if (report) setInvalid(report);
    setChecking(false);
  }, []);

  useEffect(() => {
    let current = true;
    (async () => {
      const report = await readJson<InvalidLinksResponse>(INVALID_LINKS_URL);
      if (current) showCheck(report);
    })();
    return () => {
      current = false;
    };
  }, [showCheck]);

  const recheck = async () => {
    setChecking(true);
    showCheck(
      await readJson<InvalidLinksResponse>(`${INVALID_LINKS_URL}?refresh=1`),
    );
  };

  const invalidByWork = useMemo(
    () => (invalid ? invalidLinksByWork(invalid.links) : null),
    [invalid],
  );

  const rows = useMemo(
    () =>
      mentionWorkRows({
        works,
        tagged,
        targetPublished,
        invalid: invalidByWork,
      }),
    [works, tagged, targetPublished, invalidByWork],
  );
  const data = useMemo(
    () => rows.filter((row) => matchesMentionFilter(row, filter)),
    [rows, filter],
  );
  const total = useMemo(
    () => tagged.reduce((sum, { count }) => sum + count, 0),
    [tagged],
  );

  const onCellClick = (cell: Cell<MentionWorkRow, unknown>) => {
    router.push(
      `${pathname}/${cell.row.original.uuid}?left=open:comments&${COMMENT_TAG_PARAM}=${PENDING_TAG}`,
    );
  };

  const columns: DataTableColumn<MentionWorkRow>[] = [
    {
      id: 'title',
      accessorKey: 'title',
      size: SIZE_FOR_COL.title,
      header: ({ column }) => (
        <MentionsHeader column={column} name="Work Title" />
      ),
      cell: ({ row }) => <TooltipCell content={row.original.title} />,
      onCellClick,
    },
    {
      id: 'toh',
      accessorKey: 'toh',
      size: SIZE_FOR_COL.toh,
      header: ({ column }) => <MentionsHeader column={column} name="Toh" />,
      cell: ({ row }) => <TooltipCell content={row.original.toh} />,
      sortingFn: (rowA, rowB) =>
        compareToh(rowA.original.tohSearch, rowB.original.tohSearch),
      onCellClick,
    },
    {
      id: 'pending',
      accessorKey: 'pending',
      size: SIZE_FOR_COL.pending,
      enableGlobalFilter: false,
      header: ({ column }) => <MentionsHeader column={column} name="Pending" />,
      cell: ({ row }) => <div>{row.original.pending}</div>,
      sortingFn: byCount('pending'),
      onCellClick,
    },
    {
      id: 'targetPublished',
      accessorKey: 'targetPublished',
      size: SIZE_FOR_COL.targetPublished,
      enableGlobalFilter: false,
      header: ({ column }) => (
        <MentionsHeader column={column} name="Target published" />
      ),
      cell: ({ row }) =>
        row.original.targetPublished === null ? (
          <Pending failed={targetFailed} label="Counting pending links" />
        ) : (
          <div>{row.original.targetPublished}</div>
        ),
      sortingFn: byCount('targetPublished'),
    },
    {
      id: 'invalid',
      accessorKey: 'invalid',
      size: SIZE_FOR_COL.invalid,
      enableGlobalFilter: false,
      header: ({ column }) => (
        <MentionsHeader column={column} name="Invalid links" />
      ),
      cell: ({ row }) => {
        const { invalid: count, toh, title } = row.original;
        if (checking || count === null) {
          return (
            <Pending failed={checkFailed && !checking} label="Checking links" />
          );
        }
        if (count === 0) return <div>0</div>;
        return (
          <Button
            variant="link"
            size="xs"
            className="px-0"
            aria-label={`Show invalid links in ${toh || title}`}
            onClick={() => setOpen(row.original)}
          >
            {count}
          </Button>
        );
      },
      sortingFn: byCount('invalid'),
    },
    { id: 'tohSearch', accessorKey: 'tohSearch' },
  ];

  const status = loading
    ? 'Loading pending comments…'
    : `${total} pending across ${tagged.length} ${tagged.length === 1 ? 'work' : 'works'}`;
  const checked = checking
    ? 'Checking links…'
    : checkFailed
      ? 'Could not check links'
      : invalid
        ? `Links checked ${new Date(invalid.checkedAt).toLocaleTimeString()}`
        : '';

  return (
    <>
      <DataTable
        name={TABLE_NAMES[filter]}
        columns={columns}
        data={data}
        visibility={{ tohSearch: false }}
        infiniteScroll
        resizableColumns
        filters={(table) => (
          <div className="flex flex-wrap items-center gap-6 py-4">
            <FuzzyGlobalFilter
              table={table}
              placeholder="Search mentions..."
              delay={DebounceLevel.MEDIUM}
            />
            <div className="flex items-center gap-2">
              <Select
                value={filter}
                onValueChange={(value) => setFilter(value as MentionFilter)}
              >
                <SelectTrigger aria-label="Filter works" className="w-44">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {MENTION_FILTERS.map((each) => (
                    <SelectItem key={each} value={each}>
                      {MENTION_FILTER_LABELS[each]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label="Refresh invalid links"
                    disabled={checking}
                    onClick={recheck}
                  >
                    <RotateCwIcon
                      className={checking ? 'size-4 animate-spin' : 'size-4'}
                    />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>Check links again</TooltipContent>
              </Tooltip>
            </div>
            <MutedText className="text-xs ms-auto">
              {status}
              {checked && ` · ${checked}`}
            </MutedText>
          </div>
        )}
      />
      <InvalidLinksDialog
        work={open}
        links={
          open ? (invalidByWork?.get(open.uuid) ?? ([] as InvalidLink[])) : []
        }
        onClose={() => setOpen(null)}
      />
    </>
  );
};
