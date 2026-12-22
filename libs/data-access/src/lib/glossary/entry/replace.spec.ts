import type { DataClient } from '../../types';
import { getGlossaryEntry } from './read';
import { replaceInGlossaryDefinitions } from './replace';
import { saveGlossaryEntries } from './save';
import { getWorkGlossaryDefinitions } from './work-definitions';

jest.mock('./read', () => ({ getGlossaryEntry: jest.fn() }));
jest.mock('./save', () => ({ saveGlossaryEntries: jest.fn() }));
jest.mock('./work-definitions', () => ({
  getWorkGlossaryDefinitions: jest.fn(),
}));

const readAll = getWorkGlossaryDefinitions as jest.Mock;
const readOne = getGlossaryEntry as jest.Mock;
const save = saveGlossaryEntries as jest.Mock;

const replace = (
  occurrence?: Parameters<typeof replaceInGlossaryDefinitions>[0]['occurrence'],
) =>
  replaceInGlossaryDefinitions({
    client: {} as DataClient,
    workUuid: 'w',
    searchText: 'old',
    replaceText: 'new',
    occurrence,
  });

const stale = {
  success: false,
  reason: 'stale',
  error: 'changed',
  outcomeUnknown: false,
};

beforeEach(() => {
  jest.resetAllMocks();
  // The saved entries, as the save reports them.
  save.mockImplementation(async ({ saves }) => ({
    success: true,
    entries: saves.map(
      (s: { uuid: string; change: { definition: string } }) => ({
        uuid: s.uuid,
        definition: s.change.definition,
      }),
    ),
  }));
});

describe('replaceInGlossaryDefinitions', () => {
  it('saves only the definitions that change, each guarded by what was read', async () => {
    readAll.mockResolvedValue([
      { uuid: 'a', name: 'old', definition: '<p>old old</p>' },
      { uuid: 'b', name: 'b', definition: '<p class="old">Old</p>' },
    ]);

    expect(await replace()).toEqual({
      success: true,
      replacedOccurrenceCount: 2,
      entries: [{ uuid: 'a', definition: '<p>new new</p>' }],
    });
    expect(save.mock.calls[0][0].saves).toEqual([
      {
        uuid: 'a',
        change: { definition: '<p>new new</p>' },
        expect: { definition: '<p>old old</p>' },
      },
    ]);
  });

  it('starts over from the newer text when a definition changes meanwhile', async () => {
    readAll
      .mockResolvedValueOnce([{ uuid: 'a', name: '', definition: 'old' }])
      .mockResolvedValueOnce([
        { uuid: 'a', name: '', definition: 'their old' },
      ]);
    save.mockResolvedValueOnce(stale);

    expect(await replace()).toMatchObject({
      success: true,
      entries: [{ uuid: 'a', definition: 'their new' }],
    });
  });

  it('gives up when the definitions keep changing', async () => {
    readAll.mockResolvedValue([{ uuid: 'a', name: '', definition: 'old' }]);
    save.mockResolvedValue(stale);

    expect(await replace()).toEqual(stale);
    expect(save).toHaveBeenCalledTimes(3);
  });

  it('fails without writing when the definitions cannot be read', async () => {
    readAll.mockResolvedValue(null);

    expect(await replace()).toMatchObject({ success: false, reason: 'failed' });
    expect(save).not.toHaveBeenCalled();
  });

  describe('of one occurrence', () => {
    const occurrence = { entryUuid: 'a', start: 4, definition: 'old old' };
    const found = (definition: string) =>
      readOne.mockResolvedValue({
        status: 'found',
        entry: { uuid: 'a', definition },
      });

    it('replaces it alone', async () => {
      found('old old');
      expect(await replace(occurrence)).toMatchObject({
        success: true,
        replacedOccurrenceCount: 1,
        entries: [{ uuid: 'a', definition: 'old new' }],
      });
    });

    it('refuses a definition that changed since it was read', async () => {
      found('an old old');
      expect(await replace(occurrence)).toMatchObject({
        success: false,
        reason: 'stale',
      });
      expect(save).not.toHaveBeenCalled();
    });

    it('refuses a change that lands before the save, without retrying', async () => {
      found('old old');
      save.mockResolvedValue(stale);
      expect(await replace(occurrence)).toEqual(stale);
      expect(save).toHaveBeenCalledTimes(1);
    });
  });
});
