import type { CallToolResult } from '@modelcontextprotocol/sdk/types';
import { z } from 'zod';
import { createDictionaryTools, DICTIONARY_TOOL_NAMES } from './index';
import type { DictionaryEntry, DictionarySource } from './source';

const entry: DictionaryEntry = {
  id: 'one:0',
  dictionary: { slug: 'one', title: 'One', citation: null },
  headword: 'ka',
  headwordLanguage: 'bo',
  headwordNormalized: 'ka',
  definition: 'a letter',
  equivalents: [
    { language: 'sa', term: 'Ka', normalized: 'ka' },
    { language: 'en', term: 'letter', normalized: 'letter' },
  ],
};
/** The same entry as the tools return it. */
const output = {
  ...entry,
  dictionary: { slug: 'one', title: 'One' },
  equivalents: [
    { language: 'sa', term: 'Ka', normalized: 'ka' },
    { language: 'en', term: 'letter' },
  ],
};

const found = {
  total: 1,
  truncated: false,
  dictionaries: [{ slug: 'one', title: 'One', count: 1 }],
  results: [
    {
      ...entry,
      match: {
        in: 'headword' as const,
        text: 'ka',
        normalized: 'ka',
        spellingVariant: false,
      },
      definitionTruncated: false,
      equivalentsTruncated: false,
    },
  ],
};

const REFUSED = {
  data: null,
  error: 'Permission denied: editor.read required',
};

const stub = (source: Partial<DictionarySource> = {}): DictionarySource => ({
  list: jest.fn(async () => REFUSED),
  search: jest.fn(async () => REFUSED),
  entry: jest.fn(async () => REFUSED),
  ...source,
});

const toolNamed = (source: DictionarySource, name: string) => {
  const tool = createDictionaryTools(source).find((t) => t.name === name);
  if (!tool) throw new Error(`no tool ${name}`);
  return tool;
};

const run = async (
  source: DictionarySource,
  name: string,
  args: Record<string, unknown> = {},
) => {
  const result = (await toolNamed(source, name).handler(
    args as never,
    {} as never,
  )) as CallToolResult;
  const first = result.content[0];
  const text = first.type === 'text' ? first.text : '';
  return { text, isError: result.isError === true };
};

describe('the dictionary tools', () => {
  it('are read-only and say the dictionaries are not 84000 content', () => {
    const tools = createDictionaryTools(stub());
    expect(tools.map((tool) => tool.name)).toEqual([...DICTIONARY_TOOL_NAMES]);
    for (const tool of tools) {
      expect(tool.annotations?.readOnlyHint).toBe(true);
      expect(tool.description).toMatch(/third-party/);
      expect(tool.description).toMatch(/not 84000 content/i);
    }
  });

  it.each([
    ['list-dictionaries', {}],
    ['search-dictionaries', { query: 'ka' }],
    ['get-dictionary-entry', { id: 'one:0' }],
  ])('%s passes a refusal on as an error', async (name, args) => {
    expect(await run(stub(), name, args)).toEqual({
      text: REFUSED.error,
      isError: true,
    });
  });
});

describe('list-dictionaries', () => {
  it('gives a citation only where there is one', async () => {
    const listing = {
      slug: 'one',
      title: 'One',
      headwordLanguage: 'bo' as const,
      definitionLanguages: ['en' as const],
      machineGenerated: true,
      wordSearch: true,
      entryCount: 3,
    };
    const list = async () => ({
      data: [
        { ...listing, citation: null },
        { ...listing, citation: 'One 1999' },
      ],
      error: null,
    });
    const { text } = await run(stub({ list }), 'list-dictionaries');
    expect(JSON.parse(text)).toEqual({
      dictionaries: [listing, { ...listing, citation: 'One 1999' }],
    });
  });
});

describe('search-dictionaries', () => {
  it('passes the search on and returns what it found', async () => {
    const search = jest.fn(async () => ({ data: found, error: null }));
    const args = {
      query: 'ka',
      language: 'bo',
      match: 'prefix',
      dictionaries: ['one'],
      limit: 5,
    };
    const { text } = await run(stub({ search }), 'search-dictionaries', args);
    expect(search).toHaveBeenCalledWith(args);
    expect(JSON.parse(text)).toEqual({
      ...found,
      results: [{ ...found.results[0], ...output }],
    });
  });

  it('takes `words`, and says when to use each match', () => {
    const { inputSchema, description } = toolNamed(
      stub(),
      'search-dictionaries',
    );
    const input = z.object(inputSchema as z.ZodRawShape);
    const accepts = (match: string) =>
      input.safeParse({ query: 'ka', match }).success;
    for (const mode of ['exact', 'prefix', 'words']) {
      expect(accepts(mode)).toBe(true);
      expect(description).toContain(`\`${mode}\``);
    }
    expect(accepts('meaning')).toBe(false);
  });

  it('takes null for an optional input, and only limits from 1 to 100', () => {
    const { inputSchema } = toolNamed(stub(), 'search-dictionaries');
    const input = z.object(inputSchema as z.ZodRawShape);
    const accepts = (args: object) =>
      input.safeParse({ query: 'ka', ...args }).success;
    const blank = { language: null, match: null, dictionaries: null };
    expect(accepts({ ...blank, limit: null })).toBe(true);
    expect([1, 100].map((limit) => accepts({ limit }))).toEqual([true, true]);
    expect([0, 101, 1.5].some((limit) => accepts({ limit }))).toBe(false);
  });
});

describe('get-dictionary-entry', () => {
  it('returns the entry whole', async () => {
    const source = stub({ entry: async () => ({ data: entry, error: null }) });
    const { text } = await run(source, 'get-dictionary-entry', { id: 'one:0' });
    expect(JSON.parse(text)).toEqual(output);
  });

  it('says so when there is no such entry', async () => {
    const source = stub({ entry: async () => ({ data: null, error: null }) });
    const result = await run(source, 'get-dictionary-entry', { id: 'one:9' });
    expect(result.isError).toBe(true);
    expect(result.text).toMatch(/no such dictionary entry/);
  });
});
