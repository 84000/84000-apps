import { useEffect, useMemo, useState } from 'react';
import {
  type ComparisonCell,
  type ComparisonItem,
  type FolioLookup,
  type FolioReference,
  type FolioSource,
  formatFolioReference,
  isFolioCell,
  isTextCell,
} from './comparison-set';

/** A text or folio cell's text as the view shows it. */
export type CellText =
  | { status: 'text'; text: string }
  | { status: 'loading' }
  | { status: 'not-found'; reference: string }
  | { status: 'unavailable'; reference: string };

type Loaded = Map<string, FolioLookup> | 'failed' | undefined;

/**
 * Loads the Tibetan of every folio cell in `items` once, in one call, and
 * returns a function giving a cell's text; `undefined` for an options cell or
 * no cell.
 */
export function useFolioTexts(
  items: ComparisonItem[],
  source: FolioSource,
): (cell?: ComparisonCell) => CellText | undefined {
  const refs = useMemo(() => {
    const byKey = new Map<string, FolioReference>();
    for (const item of items) {
      for (const cell of Object.values(item.cells)) {
        if (isFolioCell(cell)) {
          byKey.set(formatFolioReference(cell.folio), cell.folio);
        }
      }
    }
    return byKey;
  }, [items]);
  const [loaded, setLoaded] = useState<Loaded>();

  useEffect(() => {
    if (!refs.size) return;
    let live = true;
    const keys = [...refs.keys()];
    source
      .loadFolios([...refs.values()])
      .then((lookups) => {
        if (live) {
          setLoaded(new Map(keys.map((key, i) => [key, lookups[i]])));
        }
      })
      .catch(() => {
        if (live) setLoaded('failed');
      });
    return () => {
      live = false;
    };
  }, [refs, source]);

  return (cell) => {
    if (isTextCell(cell)) return { status: 'text', text: cell.text };
    if (!isFolioCell(cell)) return undefined;
    const reference = formatFolioReference(cell.folio);
    if (loaded === 'failed') return { status: 'unavailable', reference };
    if (!loaded) return { status: 'loading' };
    const lookup = loaded.get(reference);
    return lookup?.found
      ? { status: 'text', text: lookup.tibetan }
      : { status: 'not-found', reference };
  };
}
