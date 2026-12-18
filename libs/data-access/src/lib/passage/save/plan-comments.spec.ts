import type { Passage } from '../../types';
import type { ExistingAnnotationRow } from './diff';
import { planAnnotations } from './plan';

const passage = (content: string): Passage => ({
  uuid: 'p-1',
  workUuid: 'w-1',
  content,
  label: '1.1',
  sort: 1,
  type: 'translation',
  annotations: [],
});

const commentRow = (
  uuid: string,
  start: number,
  end: number,
  commentUuid = 'c-1',
): ExistingAnnotationRow => ({
  uuid,
  passage_uuid: 'p-1',
  type: 'comment',
  start,
  end,
  content: [{ uuid: commentUuid }],
});

const spanRow = (
  uuid: string,
  start: number,
  end: number,
): ExistingAnnotationRow => ({
  uuid,
  passage_uuid: 'p-1',
  type: 'span',
  start,
  end,
  content: [],
});

describe('planAnnotations comment anchor safety', () => {
  it('keeps an unloaded comment anchor when omitted from a passage save and remaps it on text edit', () => {
    const result = planAnnotations({
      passages: [passage('Prefix Body text')],
      annotationRows: [],
      existing: [
        commentRow('c-concurrent', 5, 9),
        spanRow('s-removed', 0, 4),
      ],
      storedContent: new Map([['p-1', 'Body text']]),
      knownCommentAnnotationUuids: [],
    });

    expect(result.deletes).toEqual(['s-removed']);
    expect(result.upserts).toEqual([
      expect.objectContaining({
        uuid: 'c-concurrent',
        type: 'comment',
        start: 12,
        end: 16,
      }),
    ]);
  });

  it('deletes a loaded comment anchor when deliberately removed by the caller', () => {
    const result = planAnnotations({
      passages: [passage('Body text')],
      annotationRows: [],
      existing: [
        commentRow('c-loaded', 0, 4),
        commentRow('c-concurrent', 5, 9, 'c-2'),
      ],
      storedContent: new Map([['p-1', 'Body text']]),
      knownCommentAnnotationUuids: ['c-loaded'],
    });

    expect(result.deletes).toEqual(['c-loaded']);
  });

  it('preserves an unloaded comment anchor even on rawAnnotations passages', () => {
    const result = planAnnotations({
      passages: [passage('Prefix Body text')],
      annotationRows: [],
      existing: [
        commentRow('c-concurrent', 5, 9),
        commentRow('c-loaded', 0, 4, 'c-2'),
      ],
      storedContent: new Map([['p-1', 'Body text']]),
      knownCommentAnnotationUuids: ['c-loaded'],
      rawPassageUuids: new Set(['p-1']),
    });

    expect(result.deletes).toEqual(['c-loaded']);
    expect(result.upserts).toEqual([
      expect.objectContaining({
        uuid: 'c-concurrent',
        type: 'comment',
        start: 12,
        end: 16,
      }),
    ]);
  });
});
