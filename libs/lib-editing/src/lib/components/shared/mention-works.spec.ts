import type { InvalidLink, Work } from '@eightyfourthousand/data-access';
import {
  invalidLinksByWork,
  matchesMentionFilter,
  mentionWorkRows,
} from './mention-works';

const WORKS = [
  { uuid: 'w1', title: 'One', toh: ['toh1'] },
  { uuid: 'w2', title: 'Two', toh: ['toh2'] },
] as unknown as Work[];

const invalidLink = (workUuid: string, uuid: string): InvalidLink => ({
  annotationUuid: uuid,
  annotationType: 'mention',
  work: { uuid: workUuid, toh: 'toh9', title: 'Nine' },
  passageUuid: 'p1',
  passageLabel: '1.1',
  linkText: null,
  target: { linkType: 'passage', uuid: 'gone', toh: null, href: null },
  reason: 'missing-target',
});

describe('mentionWorkRows', () => {
  it('keeps the server order and carries each count', () => {
    const rows = mentionWorkRows({
      works: WORKS,
      tagged: [
        { workUuid: 'w2', count: 1, latestAt: '2026-09-03T00:00:00Z' },
        { workUuid: 'w1', count: 2, latestAt: '2026-09-01T00:00:00Z' },
      ],
      targetPublished: { w1: 1 },
      invalid: invalidLinksByWork([invalidLink('w2', 'a')]),
    });

    expect(
      rows.map(({ uuid, title, pending, targetPublished, invalid }) => [
        uuid,
        title,
        pending,
        targetPublished,
        invalid,
      ]),
    ).toEqual([
      ['w2', 'Two', 1, 0, 1],
      ['w1', 'One', 2, 1, 0],
    ]);
  });

  it('adds works that have only invalid links, named from the link', () => {
    const rows = mentionWorkRows({
      works: WORKS,
      tagged: [{ workUuid: 'w1', count: 2, latestAt: '2026-09-01T00:00:00Z' }],
      targetPublished: {},
      invalid: invalidLinksByWork([
        invalidLink('w9', 'a'),
        invalidLink('w9', 'b'),
      ]),
    });

    expect(rows[1]).toMatchObject({
      uuid: 'w9',
      title: 'Nine',
      toh: 'Toh 9',
      pending: 0,
      invalid: 2,
    });
  });

  it('adds a work whose pending links are placed there by their mark', () => {
    const rows = mentionWorkRows({
      works: WORKS,
      tagged: [{ workUuid: 'w1', count: 1, latestAt: '2026-09-01T00:00:00Z' }],
      targetPublished: { w1: 1, w2: 1 },
      invalid: null,
    });

    expect(
      rows.map(({ uuid, pending, targetPublished }) => [
        uuid,
        pending,
        targetPublished,
      ]),
    ).toEqual([
      ['w1', 1, 1],
      ['w2', 0, 1],
    ]);
  });

  it('leaves the counts unknown until they are read', () => {
    const [row] = mentionWorkRows({
      works: [],
      tagged: [{ workUuid: 'w9', count: 1, latestAt: '2026-09-01T00:00:00Z' }],
      targetPublished: null,
      invalid: null,
    });

    expect(row).toMatchObject({
      uuid: 'w9',
      title: 'w9',
      targetPublished: null,
      invalid: null,
    });
  });
});

describe('matchesMentionFilter', () => {
  const row = {
    uuid: 'w1',
    title: 'One',
    toh: 'Toh 1',
    tohSearch: 'toh1',
    pending: 1,
    targetPublished: 0,
    invalid: 2,
  };

  it('filters on the chosen count', () => {
    expect(matchesMentionFilter(row, 'all')).toBe(true);
    expect(matchesMentionFilter(row, 'invalid')).toBe(true);
    expect(matchesMentionFilter(row, 'target-published')).toBe(false);
    expect(matchesMentionFilter({ ...row, invalid: null }, 'invalid')).toBe(
      false,
    );
  });
});
