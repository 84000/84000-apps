import { checkFor, fieldsOf, resolves, type Found } from './link-checks';

const UUID = '5355cc87-dbc3-4652-ba82-d8671cfe7fa2';

const found = (overrides: Partial<Found> = {}): Found => ({
  uuids: new Map(),
  tohs: new Set(),
  sides: new Map(),
  ...overrides,
});

describe('fieldsOf', () => {
  it('folds attributes spread across content items', () => {
    expect(
      fieldsOf([
        { href: '/translation/toh9#x' },
        { uuid: UUID },
        { type: 'passage' },
        { 'link-type': 'not-found' },
        { 'link-text': '[F.1.a]' },
        { toh: 'toh9' },
      ]),
    ).toEqual({
      href: '/translation/toh9#x',
      uuid: UUID,
      type: 'passage',
      status: 'not-found',
      text: '[F.1.a]',
      toh: 'toh9',
    });
  });

  it('reads nothing from content that is not an array', () => {
    expect(fieldsOf({ uuid: UUID })).toEqual({});
    expect(fieldsOf([null, 'x', { uuid: '' }])).toEqual({});
  });
});

describe('checkFor', () => {
  it('takes a link marked not found at its word', () => {
    expect(
      checkFor({ uuid: UUID, type: 'passage', status: 'not-found' }),
    ).toEqual({ kind: 'invalid', reason: 'marked-not-found' });
  });

  it('looks a typed uuid up in its own table only', () => {
    expect(checkFor({ uuid: UUID.toUpperCase(), type: 'folio' })).toEqual({
      kind: 'uuid',
      uuid: UUID,
      tables: ['folio'],
    });
  });

  it('looks an untyped uuid up everywhere a link can point', () => {
    expect(checkFor({ uuid: UUID })).toEqual({
      kind: 'uuid',
      uuid: UUID,
      tables: ['work', 'passage', 'folio', 'bibliography', 'glossary'],
    });
  });

  it('flags an unknown type, a malformed uuid and a link with no target', () => {
    expect(checkFor({ uuid: UUID, type: 'pending' })).toEqual({
      kind: 'invalid',
      reason: 'no-target',
    });
    expect(checkFor({ uuid: 'not-a-uuid' })).toEqual({
      kind: 'invalid',
      reason: 'missing-target',
    });
    expect(checkFor({ text: 'orphan' })).toEqual({
      kind: 'invalid',
      reason: 'no-target',
    });
  });

  it('reads the Toh and side of a source folio href', () => {
    expect(checkFor({ href: '/source/Toh168/folio/10' })).toEqual({
      kind: 'folio-side',
      toh: 'toh168',
      side: 10,
    });
  });

  it('reads the Toh of a translation href, with or without .html', () => {
    for (const href of [
      '/translation/toh9#UT22084-026-001-2504',
      '/translation/toh3940.html',
      '/translation/toh4568-1',
    ]) {
      expect(checkFor({ href })).toMatchObject({ kind: 'toh' });
    }
    expect(checkFor({ href: '/translation/toh3940.html' })).toEqual({
      kind: 'toh',
      toh: 'toh3940',
    });
  });

  it('flags an href it cannot check', () => {
    expect(checkFor({ href: 'https://example.org/x' })).toEqual({
      kind: 'invalid',
      reason: 'unrecognized-href',
    });
  });
});

describe('resolves', () => {
  it('finds a uuid in any of its tables', () => {
    const check = {
      kind: 'uuid' as const,
      uuid: UUID,
      tables: ['work', 'folio'],
    };
    expect(resolves(check, found())).toBe(false);
    expect(
      resolves(check, found({ uuids: new Map([['folio', new Set([UUID])]]) })),
    ).toBe(true);
  });

  it('bounds a folio side by the sides catalogued under its Toh', () => {
    const sides = found({ sides: new Map([['toh168', 98]]) });
    const side = (n: number) => ({
      kind: 'folio-side' as const,
      toh: 'toh168',
      side: n,
    });
    expect(resolves(side(1), sides)).toBe(true);
    expect(resolves(side(98), sides)).toBe(true);
    expect(resolves(side(99), sides)).toBe(false);
    expect(resolves(side(0), sides)).toBe(false);
    expect(resolves({ ...side(1), toh: 'toh9' }, sides)).toBe(false);
  });

  it('finds a Toh among the known ones', () => {
    expect(
      resolves(
        { kind: 'toh', toh: 'toh9' },
        found({ tohs: new Set(['toh9']) }),
      ),
    ).toBe(true);
    expect(resolves({ kind: 'toh', toh: 'toh9' }, found())).toBe(false);
  });
});
