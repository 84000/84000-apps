import { createMcpFolioSource } from './mcp-folio-source';

const refs = [
  { toh: 'toh44', folio: 105, side: 'b' },
  { toh: 'toh44', folio: 999, side: 'a' },
];
const text = (body: unknown, isError?: boolean) => ({
  content: [{ type: 'text', text: JSON.stringify(body) }],
  ...(isError ? { isError } : {}),
});

describe('createMcpFolioSource', () => {
  it('reads the folios with the app-only tool, in order', async () => {
    const callServerTool = jest
      .fn()
      .mockResolvedValue(
        text({ folios: [{ found: true, tibetan: 'ཀ' }, { found: false }] }),
      );

    const lookups = await createMcpFolioSource({ callServerTool }).loadFolios(
      refs,
    );

    expect(callServerTool).toHaveBeenCalledWith({
      name: 'read-comparison-folios',
      arguments: { refs },
    });
    expect(lookups).toEqual([{ found: true, tibetan: 'ཀ' }, { found: false }]);
  });

  it('treats a missing or malformed entry as not found', async () => {
    const callServerTool = jest
      .fn()
      .mockResolvedValue(text({ folios: [{ found: true }] }));

    await expect(
      createMcpFolioSource({ callServerTool }).loadFolios(refs),
    ).resolves.toEqual([{ found: false }, { found: false }]);
  });

  it('rejects when the tool fails', async () => {
    const callServerTool = jest.fn().mockResolvedValue({
      content: [{ type: 'text', text: 'denied' }],
      isError: true,
    });

    await expect(
      createMcpFolioSource({ callServerTool }).loadFolios(refs),
    ).rejects.toThrow('denied');
  });
});
