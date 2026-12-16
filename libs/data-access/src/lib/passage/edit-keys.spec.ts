import { resolvePassageKeys } from './edit-keys';
import type { InsertPassageEdit, PassageEdit } from './edits';

const P1 = '11111111-1111-4111-8111-111111111111';

const insert = (key?: string): PassageEdit => ({
  op: 'insert-passage',
  before: P1,
  content: '',
  ...(key ? { key } : {}),
});

const add = (passageUuid: string): PassageEdit => ({
  op: 'add-annotation',
  passageUuid,
  kind: 'mention',
  start: 0,
  data: { entity: 'f1', linkType: 'folio' },
});

describe('resolvePassageKeys', () => {
  it('points an add that names a key at the uuid its insert will take', () => {
    const resolved = resolvePassageKeys([insert('head'), add('head')]);
    if ('error' in resolved) throw new Error(resolved.error);

    const [uuid] = resolved.newPassageUuids.values();
    expect(resolved.keys).toEqual({ [uuid]: 'head' });
    expect(resolved.edits[1]).toMatchObject({ passageUuid: uuid });
    expect(
      resolved.newPassageUuids.get(resolved.edits[0] as InsertPassageEdit),
    ).toBe(uuid);
  });

  it('gives an insert without a key a uuid too', () => {
    const resolved = resolvePassageKeys([insert()]);
    if ('error' in resolved) throw new Error(resolved.error);
    expect(resolved.newPassageUuids.size).toBe(1);
    expect(resolved.keys).toEqual({});
  });

  it('leaves stored passage references alone', () => {
    const resolved = resolvePassageKeys([add(P1)]);
    if ('error' in resolved) throw new Error(resolved.error);
    expect(resolved.edits).toEqual([add(P1)]);
  });

  it('refuses a key used twice', () => {
    expect(resolvePassageKeys([insert('k'), insert('k')])).toEqual({
      error: expect.stringContaining('"k" is used more than once'),
    });
  });

  it('refuses an empty key', () => {
    expect(
      resolvePassageKeys([
        insert(),
        { op: 'insert-passage', before: P1, content: '', key: '' },
      ]),
    ).toEqual({
      error: expect.stringContaining('cannot be empty'),
    });
  });

  it('refuses a key that looks like a uuid', () => {
    expect(resolvePassageKeys([insert(P1.toUpperCase())])).toEqual({
      error: expect.stringContaining('looks like a uuid'),
    });
  });

  it.each<PassageEdit>([
    { op: 'remove-annotation', passageUuid: 'k', annotationUuid: 'a' },
    { op: 'delete-text', passageUuid: 'k', start: 0, end: 0, text: '' },
    { op: 'insert-passage', before: 'k', content: '' },
  ])('refuses a key named by $op', (edit) => {
    expect(resolvePassageKeys([insert('k'), edit])).toEqual({
      error: expect.stringContaining('only add-annotation can name one'),
    });
  });
});
