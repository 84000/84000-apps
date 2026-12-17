import type { DataClient } from '@eightyfourthousand/data-access';
import {
  getWorkFoliosAt,
  getWorkUuidByToh,
} from '@eightyfourthousand/data-access';
import type { McpToolDefinition } from '../../types';
import {
  COMPARISON_RESOURCE_URI,
  COMPARISON_TOOL_NAMES,
  createComparisonResource,
  createComparisonTools,
} from './index';
import { OPEN_COMPARISON_DESCRIPTION } from './open-comparison';

jest.mock('@eightyfourthousand/data-access', () => ({
  FOLIO_SIDES: ['a', 'b', 'xa', 'xb'],
  getWorkFoliosAt: jest.fn(),
  getWorkUuidByToh: jest.fn(),
}));

const mockedFoliosAt = jest.mocked(getWorkFoliosAt);
const mockedWorkByToh = jest.mocked(getWorkUuidByToh);
const client = {} as DataClient;

type Result = Awaited<ReturnType<McpToolDefinition['handler']>>;
const extra = {} as Parameters<McpToolDefinition['handler']>[1];
const [openTool, foliosTool] = createComparisonTools(client);
const call = (tool: McpToolDefinition, args: Record<string, unknown>) =>
  tool.handler(args, extra) as Promise<Result>;
const parse = (result: Result) =>
  JSON.parse((result.content[0] as { text: string }).text);

const folioRef = { toh: 'toh44', folio: 105, side: 'b' };

beforeEach(() => jest.clearAllMocks());

describe('open-comparison', () => {
  it('is model-visible and links to the view', () => {
    expect(openTool.name).toBe(COMPARISON_TOOL_NAMES.open);
    expect(openTool._meta).toMatchObject({
      ui: { resourceUri: COMPARISON_RESOURCE_URI, visibility: ['model'] },
    });
  });

  it('opens a set without reading anything, and says how decisions return', async () => {
    const result = await call(openTool, {
      columns: [
        { id: 'bo', label: 'Tibetan' },
        { id: 'en', label: 'English' },
      ],
      items: [
        { id: 'i1', cells: { bo: { folio: folioRef }, en: { text: 'x' } } },
        { id: 'i2', cells: { en: { text: 'y' } } },
      ],
    });
    expect(result.isError).toBeUndefined();
    const body = parse(result);
    expect(body).toMatchObject({ ok: true, items: 2 });
    expect(body.message).toMatch(/2 items/);
    expect(body.message).toMatch(/"Comparison decisions"/);
    expect(body.message).toMatch(/cannot show MCP Apps.*Claude Desktop/);
    expect(mockedFoliosAt).not.toHaveBeenCalled();
    expect(mockedWorkByToh).not.toHaveBeenCalled();
  });

  it('refuses a set, naming the problems', async () => {
    const result = await call(openTool, {
      columns: [{ id: 'a', label: 'A' }],
      items: [{ id: 'i1', cells: { b: { text: 'x' } } }],
    });
    expect(result.isError).toBe(true);
    const body = parse(result);
    expect(body.ok).toBe(false);
    expect(body.problems).toEqual([
      'Item "i1", cell "b" is keyed by an id that is not a column.',
    ]);
    expect(body.message).toMatch(/refused and nothing was shown/);
  });

  it('describes the view in at most 1,800 characters, with no bilingual name', () => {
    expect(openTool.description).toBe(OPEN_COMPARISON_DESCRIPTION);
    expect(OPEN_COMPARISON_DESCRIPTION.length).toBeLessThanOrEqual(1800);
    expect(OPEN_COMPARISON_DESCRIPTION).toMatch(/saves nothing/);
    expect(OPEN_COMPARISON_DESCRIPTION).toMatch(/folio/);
    expect(OPEN_COMPARISON_DESCRIPTION).toMatch(/come back as a message/);
    expect(OPEN_COMPARISON_DESCRIPTION).not.toMatch(/bilingual/i);
  });
});

describe('read-comparison-folios', () => {
  it('is app-only', () => {
    expect(foliosTool.name).toBe(COMPARISON_TOOL_NAMES.readFolios);
    expect(foliosTool._meta).toMatchObject({ ui: { visibility: ['app'] } });
  });

  it('returns each reference in order, found or not, reading each once', async () => {
    mockedWorkByToh.mockImplementation(async ({ toh }) =>
      toh === 'toh44' ? 'work-44' : null,
    );
    mockedFoliosAt.mockImplementation(async ({ folioNumber }) =>
      folioNumber === 105
        ? {
            folios: [
              { uuid: 'f', content: 'ཀ་ཁ།', volume: 1, folio: 105, side: 'b' },
            ],
            startIndex: 0,
            hasMoreBefore: false,
            hasMoreAfter: false,
          }
        : null,
    );

    const result = await call(foliosTool, {
      refs: [
        folioRef,
        { toh: 'toh44', folio: 999, side: 'a' },
        { toh: 'toh9999', folio: 1, side: 'a' },
        folioRef,
      ],
    });

    expect(parse(result)).toEqual({
      folios: [
        { found: true, tibetan: 'ཀ་ཁ།' },
        { found: false },
        { found: false },
        { found: true, tibetan: 'ཀ་ཁ།' },
      ],
    });
    expect(mockedWorkByToh).toHaveBeenCalledTimes(2);
    expect(mockedFoliosAt).toHaveBeenCalledTimes(2);
    expect(mockedFoliosAt).toHaveBeenCalledWith(
      expect.objectContaining({
        client,
        uuid: 'work-44',
        toh: 'toh44',
        folioNumber: 105,
        side: 'b',
      }),
    );
  });

  it('reads a null volume as no volume', async () => {
    mockedWorkByToh.mockResolvedValue('work-44');
    mockedFoliosAt.mockResolvedValue(null);
    await call(foliosTool, { refs: [{ ...folioRef, volume: null }] });
    expect(mockedFoliosAt).toHaveBeenCalledWith(
      expect.objectContaining({ folioNumber: 105, volume: undefined }),
    );
  });

  it('reports a failed read as not found', async () => {
    mockedWorkByToh.mockRejectedValue(new Error('down'));
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    const result = await call(foliosTool, { refs: [folioRef] });
    expect(parse(result)).toEqual({ folios: [{ found: false }] });
  });
});

describe('createComparisonResource', () => {
  it('serves the HTML as an MCP App resource', () => {
    expect(createComparisonResource('<html></html>')).toMatchObject({
      uri: COMPARISON_RESOURCE_URI,
      mimeType: 'text/html;profile=mcp-app',
      text: '<html></html>',
    });
  });
});
