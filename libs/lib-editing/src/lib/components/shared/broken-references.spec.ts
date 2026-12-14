import type { Work } from '@eightyfourthousand/data-access';
import { brokenReferenceRows } from './broken-references';

const works = [
  { uuid: 'w1', title: 'The Play in Full', toh: ['toh95'] } as unknown as Work,
];

describe('brokenReferenceRows', () => {
  it('names the holding passage of an endnote link, from the work list', () => {
    expect(
      brokenReferenceRows(works, [
        {
          kind: 'end-note-link',
          uuid: 'a1',
          target: 'gone',
          workUuid: 'w1',
          toh: 'toh95',
          passageUuid: 'p1',
          passageLabel: '1.4',
        },
      ]),
    ).toEqual([
      {
        uuid: 'a1',
        kind: 'Endnote link',
        workUuid: 'w1',
        title: 'The Play in Full',
        toh: 'Toh 95',
        tohSearch: 'toh95',
        where: '1.4',
        passageUuid: 'p1',
        target: 'gone',
      },
    ]);
  });

  it('names the Toh of an alignment placed in no work', () => {
    const [row] = brokenReferenceRows(works, [
      { kind: 'alignment', uuid: 'al', target: 'gone', toh: '1' },
    ]);
    expect(row).toMatchObject({ title: 'Unknown work', toh: 'Toh 1' });
  });

  it('places an alignment by its folios, in a work not on the list', () => {
    const [row] = brokenReferenceRows(works, [
      {
        kind: 'alignment',
        uuid: 'al',
        target: 'gone',
        workUuid: 'w9',
        toh: 'toh44,toh45',
        startFolio: '3.a',
        endFolio: '3.b',
      },
    ]);
    expect(row).toMatchObject({
      kind: 'Tibetan alignment',
      title: 'w9',
      toh: 'Toh 44, Toh 45',
      tohSearch: 'toh44 toh45',
      where: 'F.3.a–3.b',
      passageUuid: null,
    });
  });
});
