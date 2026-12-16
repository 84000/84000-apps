import { annotationFromDTO, type AnnotationDTO } from '../types';
import type { AnnotationListing } from './types';

/** Fields every annotation has, listed apart from the type's own. */
const BASE_FIELDS = new Set([
  'uuid',
  'start',
  'end',
  'type',
  'toh',
  'passageUuid',
  'validated',
]);

/**
 * A stored or planned row as an `add-annotation` would describe it, so a row
 * removed from one passage and added to another compare field by field.
 */
export const annotationListing = (
  row: AnnotationDTO,
  {
    passage,
    length,
    withUuid,
  }: { passage: string; length: number; withUuid: boolean },
): AnnotationListing => {
  const annotation = annotationFromDTO(row, length);
  const data = Object.fromEntries(
    Object.entries(annotation).filter(
      ([field, value]) => !BASE_FIELDS.has(field) && value !== undefined,
    ),
  );
  return {
    passage,
    ...(withUuid ? { uuid: row.uuid } : {}),
    kind: row.type,
    start: row.start,
    end: row.end,
    toh: annotation.toh ?? [],
    data,
  };
};
