import { createGetGlossaryTermTool } from './get-glossary-term';
import type { DataClient } from '@eightyfourthousand/data-access';

import {
  getGlossaryEntry,
  getGlossaryEntryAuthority,
  getGlossaryInstance,
} from '@eightyfourthousand/data-access';

jest.mock('@eightyfourthousand/data-access', () => ({
  CONTENT_SOURCES: ['draft', 'published'],
  getGlossaryInstance: jest.fn(),
  getGlossaryEntry: jest.fn(),
  getGlossaryEntryAuthority: jest.fn(),
}));
const mocked = jest.mocked(getGlossaryInstance);
const mockedEntry = jest.mocked(getGlossaryEntry);
const mockedAuthority = jest.mocked(getGlossaryEntryAuthority);

const ENTRY = {
  uuid: 'g1',
  workUuid: 'w1',
  authorityUuid: 'a1',
  definition: '<p>The mind.</p>',
  definitionRend: 'appendWithStandard',
  glossMode: 'marked',
  names: [
    {
      glossaryUuid: 'g1',
      nameUuid: 'n1',
      nameAuthorityUuid: 'a1',
      language: 'en',
      content: 'mind',
      contentTransformed: null,
      termType: 'translationMain',
      attestation: null,
    },
    {
      glossaryUuid: 'g2',
      nameUuid: 'n2',
      nameAuthorityUuid: 'a1',
      language: 'Bo-Ltn',
      content: 'sems',
      contentTransformed: '\u0f66\u0f7a\u0f58\u0f66',
      termType: null,
      attestation: 'attestedSource',
    },
  ],
};
const AUTHORITY = { uuid: 'a1', xmlId: 'entity-7', headword: 'citta' };

describe('get-glossary-term tool', () => {
  const client = {} as DataClient;
  const tool = createGetGlossaryTermTool(client);
  const extra = {} as Parameters<typeof tool.handler>[1];

  beforeEach(() => jest.clearAllMocks());

  it('has correct metadata', () => {
    expect(tool.name).toBe('get-glossary-term');
    expect(tool.annotations?.readOnlyHint).toBe(true);
  });

  it('returns glossary term data', async () => {
    const term = { uuid: 'g1', names: { english: 'Buddha' } };
    mocked.mockResolvedValue(term as any);

    const result = await tool.handler({ uuid: 'g1' }, extra);

    expect(mocked).toHaveBeenCalledWith({
      client,
      uuid: 'g1',
      source: undefined,
    });
    expect(result.content[0]).toEqual({
      type: 'text',
      text: JSON.stringify(term, null, 2),
    });
  });

  it('returns error when not found', async () => {
    mocked.mockResolvedValue(undefined);

    const result = await tool.handler({ uuid: 'missing' }, extra);
    expect(result.isError).toBe(true);
  });

  it('forwards an explicit draft source', async () => {
    mocked.mockResolvedValue({ uuid: 'g1', workUuid: 'w1' } as any);
    mockedEntry.mockResolvedValue({ status: 'found', entry: ENTRY } as any);
    mockedAuthority.mockResolvedValue({
      status: 'found',
      authority: AUTHORITY,
    });

    await tool.handler({ uuid: 'g1', source: 'draft' }, extra);

    expect(mocked).toHaveBeenCalledWith(
      expect.objectContaining({ source: 'draft' }),
    );
  });

  it('leaves the source unset so data-access applies the published default', async () => {
    mocked.mockResolvedValue({ uuid: 'g1' } as any);

    await tool.handler({ uuid: 'g1' }, extra);

    expect(mocked).toHaveBeenCalledWith(
      expect.objectContaining({ source: undefined }),
    );
  });

  describe('the full entry', () => {
    const term = {
      uuid: 'g1',
      authority: 'a1',
      workUuid: 'w1',
      definition: '<p>The mind.</p>',
      termNumber: 0,
      names: { english: 'mind', wylie: 'sems' },
    };

    const body = (result: Awaited<ReturnType<typeof tool.handler>>) =>
      JSON.parse((result.content[0] as { text: string }).text);

    beforeEach(() => {
      mocked.mockResolvedValue(term as any);
      mockedEntry.mockResolvedValue({ status: 'found', entry: ENTRY } as any);
      mockedAuthority.mockResolvedValue({
        status: 'found',
        authority: AUTHORITY,
      });
    });

    it('adds the entry and its authority to the term under source draft', async () => {
      const result = await tool.handler({ uuid: 'g1', source: 'draft' }, extra);

      expect(result.isError).toBeUndefined();
      expect(mockedEntry).toHaveBeenCalledWith({
        client,
        workUuid: 'w1',
        uuid: 'g1',
      });
      expect(mockedAuthority).toHaveBeenCalledWith({ client, uuid: 'a1' });
      expect(body(result)).toEqual({
        ...term,
        entry: ENTRY,
        authorityRecord: AUTHORITY,
      });
    });

    it('returns the entry exactly as data-access reads it, so it matches the before of a dry run', async () => {
      const result = await tool.handler({ uuid: 'g1', source: 'draft' }, extra);

      // Not reshaped: every field of the stored entry, with the names'
      // attestation, term type and names uuid.
      expect(body(result).entry).toEqual(JSON.parse(JSON.stringify(ENTRY)));
      expect(Object.keys(body(result).entry).sort()).toEqual(
        Object.keys(ENTRY).sort(),
      );
    });

    it('reads the entry by the term\u2019s uuid when a child uuid resolved to its parent', async () => {
      mocked.mockResolvedValue({ ...term, uuid: 'parent' } as any);

      await tool.handler({ uuid: 'g2', source: 'draft' }, extra);

      expect(mockedEntry).toHaveBeenCalledWith(
        expect.objectContaining({ uuid: 'parent' }),
      );
    });

    it.each([undefined, 'published' as const])(
      'leaves the published term as it was, without reading the draft tables (source %s)',
      async (source) => {
        const result = await tool.handler({ uuid: 'g1', source }, extra);

        expect(body(result)).toEqual(term);
        expect(mockedEntry).not.toHaveBeenCalled();
        expect(mockedAuthority).not.toHaveBeenCalled();
      },
    );

    it('has a null authorityRecord when the authority is missing', async () => {
      mockedAuthority.mockResolvedValue({ status: 'not-found' });

      const result = await tool.handler({ uuid: 'g1', source: 'draft' }, extra);

      expect(body(result).authorityRecord).toBeNull();
      expect(body(result).entry).toEqual(ENTRY);
    });

    it('is an error when the entry read fails or the entry is missing', async () => {
      mockedEntry.mockResolvedValue({ status: 'failed', error: 'denied' });
      const failed = await tool.handler({ uuid: 'g1', source: 'draft' }, extra);
      expect(failed.isError).toBe(true);
      expect(failed.content[0]).toMatchObject({
        text: expect.stringContaining('denied'),
      });

      mockedEntry.mockResolvedValue({ status: 'not-found' });
      const missing = await tool.handler(
        { uuid: 'g1', source: 'draft' },
        extra,
      );
      expect(missing.isError).toBe(true);
    });

    it('is an error when the authority read fails', async () => {
      mockedAuthority.mockResolvedValue({ status: 'failed', error: 'denied' });

      const result = await tool.handler({ uuid: 'g1', source: 'draft' }, extra);

      expect(result.isError).toBe(true);
    });
  });
});
