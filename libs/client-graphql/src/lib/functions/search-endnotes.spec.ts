import type { GraphQLClient } from '../graphql-client';
import { print, type DocumentNode } from 'graphql';
import { searchEndnotes } from './search-endnotes';

const clientAnswering = (answer: () => Promise<unknown>) => {
  const request = jest.fn(answer);
  return { client: { request } as unknown as GraphQLClient, request };
};

describe('searchEndnotes', () => {
  it('asks for the endnotes whose label matches', async () => {
    const { client, request } = clientAnswering(async () => ({
      work: { uuid: 'w', passages: { nodes: [] } },
    }));

    await searchEndnotes({ client, uuid: 'w', label: 'n.5%', limit: 20 });

    const [document, variables] = request.mock.calls[0] as unknown as [
      DocumentNode,
      unknown,
    ];
    expect(print(document)).toContain('query SearchEndnotes');
    expect(variables).toEqual({
      uuid: 'w',
      limit: 20,
      filter: { types: ['endnotes'], label: 'n.5%' },
    });
  });

  it('returns each match, a null label included', async () => {
    const { client } = clientAnswering(async () => ({
      work: {
        uuid: 'w',
        passages: {
          nodes: [
            { uuid: 'a', content: 'one', label: 'n.5', sort: 5 },
            { uuid: 'b', content: 'two', label: null, sort: 6 },
          ],
        },
      },
    }));

    await expect(
      searchEndnotes({ client, uuid: 'w', label: 'n.5%' }),
    ).resolves.toEqual([
      { uuid: 'a', content: 'one', label: 'n.5', sort: 5 },
      { uuid: 'b', content: 'two', label: null, sort: 6 },
    ]);
  });

  it('returns nothing for a work it cannot read', async () => {
    const { client } = clientAnswering(async () => ({ work: null }));

    await expect(
      searchEndnotes({ client, uuid: 'w', label: 'n.5%' }),
    ).resolves.toEqual([]);
  });

  it('passes a failed request on', async () => {
    const { client } = clientAnswering(async () => {
      throw new Error('offline');
    });

    await expect(
      searchEndnotes({ client, uuid: 'w', label: 'n.5%' }),
    ).rejects.toThrow('offline');
  });
});
