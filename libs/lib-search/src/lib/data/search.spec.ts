import type { DataClient } from '@eightyfourthousand/data-access';
import { searchWithClient } from './search';

jest.mock('@eightyfourthousand/data-access/ssr', () => ({
  createServerClient: jest.fn(),
}));

const EMPTY = {
  passage_matches: [],
  alignment_matches: [],
  bibliography_matches: [],
  glossary_matches: [],
};

const clientReturning = () => {
  const rpc = jest.fn().mockResolvedValue({ data: EMPTY, error: null });
  return { client: { rpc } as unknown as DataClient, rpc };
};

describe('searchWithClient', () => {
  it('sends the draft search the Wylie of a Tibetan-script query', async () => {
    const { client, rpc } = clientReturning();
    await searchWithClient({
      client,
      text: 'བྱང་ཆུབ།',
      uuid: 'work',
      toh: 'toh1',
      source: 'draft',
    });
    expect(rpc).toHaveBeenCalledWith('translation_search', {
      search_term: 'བྱང་ཆུབ།',
      work_uuid: 'work',
      toh: 'toh1',
      use_regex: false,
      wylie_term: 'byang chub',
    });
  });

  it('sends no Wylie for a Latin query, a regex or the published search', async () => {
    const cases = [
      { text: 'byang chub', source: 'draft' as const },
      { text: 'བྱང་ཆུབ', source: 'draft' as const, useRegex: true },
      { text: 'བྱང་ཆུབ', source: 'published' as const },
    ];
    for (const options of cases) {
      const { client, rpc } = clientReturning();
      await searchWithClient({ client, uuid: 'work', toh: 'toh1', ...options });
      expect(rpc.mock.calls[0][1]).not.toHaveProperty('wylie_term');
    }
  });
});
