import type { AnnotationDTO } from '../types';
import { annotationListing } from './annotation-listing';

const marker: AnnotationDTO = {
  uuid: 'a1',
  passage_uuid: 'p1',
  type: 'mention',
  start: 0,
  end: 0,
  toh: 'toh772',
  content: [
    { uuid: 'folio-1' },
    { type: 'folio' },
    { text: 'F.105.b' },
    { same_work: true },
    { toh: 'toh772' },
  ],
};

describe('annotationListing', () => {
  it('lists a row with the fields add-annotation data takes', () => {
    expect(
      annotationListing(marker, { passage: 'p1', length: 0, withUuid: true }),
    ).toEqual({
      passage: 'p1',
      uuid: 'a1',
      kind: 'mention',
      start: 0,
      end: 0,
      toh: ['toh772'],
      data: {
        entity: 'folio-1',
        linkType: 'folio',
        text: 'F.105.b',
        isSameWork: true,
        linkToh: 'toh772',
      },
    });
  });

  it('lists the same marker on another passage the same way, apart from passage and uuid', () => {
    const moved = { ...marker, uuid: 'a2', passage_uuid: 'p2' };
    const removed = annotationListing(marker, {
      passage: 'p1',
      length: 0,
      withUuid: true,
    });
    expect(
      annotationListing(moved, { passage: 'head', length: 0, withUuid: false }),
    ).toEqual({ ...removed, passage: 'head', uuid: undefined });
  });

  it('lists a row with no toh with an empty list', () => {
    const listing = annotationListing(
      { ...marker, toh: undefined },
      { passage: 'p1', length: 0, withUuid: false },
    );
    expect(listing.toh).toEqual([]);
    expect(listing).not.toHaveProperty('uuid');
  });
});
