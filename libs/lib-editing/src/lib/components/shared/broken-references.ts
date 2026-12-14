import type { BrokenPassageReferenceEntry } from '@eightyfourthousand/client-graphql';
import type { Work } from '@eightyfourthousand/data-access';
import { parseToh } from '@eightyfourthousand/lib-utils';

/** One row of the Broken references tab. */
export type BrokenReferenceRow = {
  uuid: string;
  kind: string;
  workUuid: string | null;
  title: string;
  toh: string;
  tohSearch: string;
  /** Where the reference lives: the holding passage, or the folios. */
  where: string;
  /** The holding passage, for an endnote link. */
  passageUuid: string | null;
  /** The missing passage. */
  target: string;
};

const KINDS: Record<string, string> = {
  'end-note-link': 'Endnote link',
  alignment: 'Tibetan alignment',
};

const folios = (start?: string | null, end?: string | null) =>
  start ? `F.${start}${end && end !== start ? `–${end}` : ''}` : '';

/**
 * One row per broken reference, with its work's title and Toh from `works`
 * when it is one of them.
 */
export const brokenReferenceRows = (
  works: Work[],
  references: BrokenPassageReferenceEntry[],
): BrokenReferenceRow[] => {
  const byUuid = new Map(works.map((work) => [work.uuid, work]));
  return references.map((reference) => {
    const work = reference.workUuid ? byUuid.get(reference.workUuid) : null;
    // An alignment's own Toh is a bare number.
    const toh =
      work?.toh.join(',') ?? (reference.toh?.replace(/^(?!toh)/, 'toh') || '');
    return {
      uuid: reference.uuid,
      kind: KINDS[reference.kind] ?? reference.kind,
      workUuid: reference.workUuid ?? null,
      title: work?.title ?? reference.workUuid ?? 'Unknown work',
      toh: toh ? parseToh(toh) : '',
      tohSearch: toh.replace(/,/g, ' '),
      where:
        reference.kind === 'alignment'
          ? folios(reference.startFolio, reference.endFolio)
          : reference.passageLabel || 'Unlabelled passage',
      passageUuid: reference.passageUuid ?? null,
      target: reference.target,
    };
  });
};
