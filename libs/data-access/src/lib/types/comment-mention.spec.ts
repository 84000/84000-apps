import {
  commentMentionFromDTO,
  commentMentionLabel,
  normalizeCommentMentionFolio,
} from './comment-mention';

describe('commentMentionLabel', () => {
  it('names the work, then the folio or passage it narrows to', () => {
    expect(commentMentionLabel({ toh: 'toh3887' })).toBe('Toh 3887');
    expect(commentMentionLabel({ toh: 'toh3887', folio: 'F.111.b' })).toBe(
      'Toh 3887, F.111.b',
    );
    expect(commentMentionLabel({ toh: 'toh1-1', passageLabel: '2.7.12' })).toBe(
      'Toh 1-1, 2.7.12',
    );
  });
});

describe('commentMentionFromDTO', () => {
  it('keeps the passage label once the passage is gone', () => {
    expect(
      commentMentionFromDTO({
        uuid: 'm-1',
        comment_uuid: 'c-1',
        position: 0,
        work_uuid: 'w-1',
        toh: 'toh226',
        folio: null,
        passage_uuid: null,
        passage_label: '1.3',
      }),
    ).toEqual({
      uuid: 'm-1',
      workUuid: 'w-1',
      toh: 'toh226',
      passageLabel: '1.3',
      label: 'Toh 226, 1.3',
    });
  });
});

describe('normalizeCommentMentionFolio', () => {
  it('writes a folio or a range as stored', () => {
    expect(normalizeCommentMentionFolio(' f.111.B ')).toBe('F.111.b');
    expect(normalizeCommentMentionFolio('F.12.a - F.013.b')).toBe(
      'F.12.a–F.13.b',
    );
  });

  it('refuses what is not a folio', () => {
    expect(normalizeCommentMentionFolio('111b')).toBeUndefined();
    expect(normalizeCommentMentionFolio('F.12.c')).toBeUndefined();
  });
});
