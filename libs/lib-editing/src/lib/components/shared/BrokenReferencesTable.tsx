'use client';

import {
  DataTable,
  DataTableColumn,
  DebounceLevel,
  FuzzyGlobalFilter,
  MutedText,
  SortableHeader,
  TooltipCell,
} from '@eightyfourthousand/design-system';
import {
  createGraphQLClient,
  getBrokenPassageReferences,
  type BrokenPassageReferenceEntry,
} from '@eightyfourthousand/client-graphql';
import type { Work } from '@eightyfourthousand/data-access';
import { compareToh } from '@eightyfourthousand/lib-utils';
import { usePathname } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import {
  brokenReferenceRows,
  type BrokenReferenceRow,
} from './broken-references';

const SIZE_FOR_COL: { [key: string]: number } = {
  title: 40,
  toh: 12,
  kind: 16,
  where: 16,
  target: 16,
};

const Header = SortableHeader<BrokenReferenceRow>;

const LINK = 'underline underline-offset-2';

/**
 * Alignments and endnote links, across the library, whose passage no longer
 * exists. An endnote link opens the passage holding it; an alignment, which has
 * no passage, opens its work.
 */
export const BrokenReferencesTable = ({ works }: { works: Work[] }) => {
  const pathname = usePathname();
  const client = useMemo(() => createGraphQLClient(), []);
  const [references, setReferences] = useState<
    BrokenPassageReferenceEntry[] | null
  >([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let current = true;
    (async () => {
      const read = await getBrokenPassageReferences({ client });
      if (!current) return;
      setReferences(read);
      setLoading(false);
    })();
    return () => {
      current = false;
    };
  }, [client]);

  const data = useMemo(
    () => brokenReferenceRows(works, references ?? []),
    [works, references],
  );

  const columns: DataTableColumn<BrokenReferenceRow>[] = [
    {
      id: 'title',
      accessorKey: 'title',
      size: SIZE_FOR_COL.title,
      header: ({ column }) => <Header column={column} name="Work Title" />,
      cell: ({ row }) =>
        row.original.workUuid ? (
          <a href={`${pathname}/${row.original.workUuid}`} className={LINK}>
            <TooltipCell content={row.original.title} />
          </a>
        ) : (
          <TooltipCell content={row.original.title} />
        ),
    },
    {
      id: 'toh',
      accessorKey: 'toh',
      size: SIZE_FOR_COL.toh,
      header: ({ column }) => <Header column={column} name="Toh" />,
      cell: ({ row }) => <TooltipCell content={row.original.toh} />,
      sortingFn: (rowA, rowB) =>
        compareToh(rowA.original.tohSearch, rowB.original.tohSearch),
    },
    {
      id: 'kind',
      accessorKey: 'kind',
      size: SIZE_FOR_COL.kind,
      header: ({ column }) => <Header column={column} name="Reference" />,
      cell: ({ row }) => <div>{row.original.kind}</div>,
    },
    {
      id: 'where',
      accessorKey: 'where',
      size: SIZE_FOR_COL.where,
      header: ({ column }) => <Header column={column} name="Where" />,
      cell: ({ row }) =>
        row.original.passageUuid ? (
          <a
            href={`/entity/passage/${row.original.passageUuid}`}
            className={LINK}
          >
            {row.original.where}
          </a>
        ) : (
          <div>{row.original.where}</div>
        ),
    },
    {
      id: 'target',
      accessorKey: 'target',
      size: SIZE_FOR_COL.target,
      header: ({ column }) => <Header column={column} name="Missing Passage" />,
      cell: ({ row }) => <TooltipCell content={row.original.target} />,
    },
    { id: 'tohSearch', accessorKey: 'tohSearch' },
  ];

  return (
    <DataTable
      name="broken-references"
      columns={columns}
      data={data}
      visibility={{ tohSearch: false }}
      infiniteScroll
      resizableColumns
      filters={(table) => (
        <div className="flex flex-wrap items-center gap-6 py-4">
          <FuzzyGlobalFilter
            table={table}
            placeholder="Search broken references..."
            delay={DebounceLevel.MEDIUM}
          />
          <MutedText className="text-xs ms-auto">
            {loading
              ? 'Loading broken references…'
              : references === null
                ? 'Couldn’t read broken references'
                : `${data.length} broken ${data.length === 1 ? 'reference' : 'references'}`}
          </MutedText>
        </div>
      )}
    />
  );
};
