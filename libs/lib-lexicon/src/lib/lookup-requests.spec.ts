import { createClient } from '@supabase/supabase-js';
import { getDictionaryEntry, searchDictionaries } from './lookup';

// The requests the API receives, from the real client.

type Answer = { rows: unknown; total?: number; status?: number };

const SOURCE = {
  uuid: 'u',
  slug: 'one',
  title: 'One',
  citation: null,
  headword_language: 'bo',
  definition_languages: ['en'],
  machine_generated: false,
};
const ENTRY = {
  position: 7,
  headword: 'ka',
  headword_normalized: 'ka',
  definition_text: 'a letter',
  equivalents: [],
};
const KEY = {
  entry_position: 7,
  key: 'ka',
  key_normalized: 'ka',
  entries: { sources: { uuid: 'u', slug: 'one' } },
};

const connect = (answer: (table: string, url: URL) => Answer) => {
  const requests: string[] = [];
  const client = createClient('http://api.test', 'anon', {
    auth: { persistSession: false },
    global: {
      fetch: async (input) => {
        const url = new URL(String(input));
        const table = url.pathname.split('/').pop() ?? '';
        requests.push(
          `${table}${decodeURIComponent(url.search.replace(/\+/g, ' '))}`,
        );
        const { rows, total = 0, status = 200 } = answer(table, url);
        return new Response(JSON.stringify(rows), {
          status,
          headers: { 'Content-Range': `0-0/${total}` },
        });
      },
    },
  });
  return { client, requests };
};

/** In any order, as some are sent together. */
const expectRequests = (requests: string[], expected: string[]) =>
  expect([...requests].sort()).toEqual([...expected].sort());

/** One lookup key matches, and nothing else does. */
const oneKey = (table: string, url: URL): Answer => {
  if (table === 'sources') {
    const wanted = url.searchParams.has('entries.position');
    return { rows: [{ ...SOURCE, ...(wanted ? { entries: [ENTRY] } : {}) }] };
  }
  const past = url.searchParams.get('offset') === '10000';
  return table === 'lookup_keys' && !past
    ? { rows: [KEY], total: 1 }
    : { rows: [] };
};

const SOURCE_COLUMNS =
  'uuid,slug,title,citation,headword_language,definition_languages,machine_generated';
const KEY_ROWS =
  'lookup_keys?select=entry_position,key,key_normalized,entries!inner(sources!inner(uuid,slug))&entries.sources.slug=in.(one)';
const ENTRY_ROWS =
  'entries?select=position,headword,headword_normalized,sources!inner(uuid,slug)&sources.slug=in.(one)';
const PAGE =
  '&order=source_uuid.asc,entry_position.asc,position.asc&offset=0&limit=1000';
const READ_ENTRY = `sources?select=${SOURCE_COLUMNS},entries(position,headword,headword_normalized,definition_text,equivalents(position,language,term,term_normalized))&slug=eq.one&entries.position=in.(7)`;

describe('the requests of a lookup', () => {
  it('compares an exact search with each spelling, quoted', async () => {
    const { client, requests } = connect(oneKey);
    const { total, results } = await searchDictionaries(client, {
      query: 'g.yo "\\',
      language: 'bo',
    });
    expect([total, results.map(({ id }) => id)]).toEqual([1, ['one:7']]);
    const spellings = 'in.("g.yo \\"\\\\","gyo \\"\\\\")';
    expectRequests(requests, [
      `sources?select=${SOURCE_COLUMNS}`,
      `${ENTRY_ROWS}&headword_normalized=${spellings}&limit=1`,
      `${KEY_ROWS}&key_normalized=${spellings}&limit=1`,
      `${KEY_ROWS}&key_normalized=${spellings}${PAGE}`,
      READ_ENTRY,
    ]);
  });

  it('asks for one row past the limit before counting a prefix', async () => {
    const { client, requests } = connect(oneKey);
    await searchDictionaries(client, {
      query: 'ka',
      language: 'bo',
      match: 'prefix',
    });
    const heads = '&headword_normalized=gte.ka&headword_normalized=lt.kb';
    const keys = '&key_normalized=gte.ka&key_normalized=lt.kb';
    expectRequests(requests, [
      `sources?select=${SOURCE_COLUMNS}`,
      `${ENTRY_ROWS}${heads}&offset=10000&limit=1`,
      `${KEY_ROWS}${keys}&offset=10000&limit=1`,
      `${ENTRY_ROWS}${heads}&limit=1`,
      `${KEY_ROWS}${keys}&limit=1`,
      `${KEY_ROWS}${keys}${PAGE}`,
      READ_ENTRY,
    ]);
  });

  it.each([
    ['refuses a prefix past the limit, though', [KEY], /longer prefix/],
    ['passes the failure on when no read is past it and', [], 'timeout'],
  ])('%s another read timed out', async (_, rows, message) => {
    const { client } = connect((table, url) => {
      if (table === 'sources') return oneKey(table, url);
      return table === 'entries'
        ? { rows: { message: 'timeout' }, status: 500 }
        : { rows };
    });
    const search = { query: 's', language: 'bo', match: 'prefix' } as const;
    await expect(searchDictionaries(client, search)).rejects.toThrow(message);
  });

  it('reads an entry in one request', async () => {
    const { client, requests } = connect(oneKey);
    expect((await getDictionaryEntry(client, 'one:7'))?.headword).toBe('ka');
    expectRequests(requests, [READ_ENTRY]);
  });

  it('fails when a request does, with its message', async () => {
    const { client } = connect((table, url) =>
      table === 'entries'
        ? { rows: { message: 'statement timeout' }, status: 500 }
        : oneKey(table, url),
    );
    await expect(
      searchDictionaries(client, { query: 'ka', language: 'bo' }),
    ).rejects.toThrow('statement timeout');
  });

  it('never answers from rows that fall short of their count', async () => {
    const { client } = connect((table, url) => {
      const answer = oneKey(table, url);
      return table === 'lookup_keys' ? { ...answer, total: 2 } : answer;
    });
    await expect(
      searchDictionaries(client, { query: 'ka', language: 'bo' }),
    ).rejects.toThrow(/being replaced/);
  });
});
