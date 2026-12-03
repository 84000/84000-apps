import { z } from 'zod';
import { createApplySharedEditsTool } from './apply-shared-edits';
import type { DataClient } from '@eightyfourthousand/data-access';

import {
  applySharedEdits,
  hasPermission,
} from '@eightyfourthousand/data-access';

jest.mock('@eightyfourthousand/data-access', () => ({
  applySharedEdits: jest.fn(),
  hasPermission: jest.fn(),
}));

const mockedApply = jest.mocked(applySharedEdits);
const mockedHasPermission = jest.mocked(hasPermission);

const UUID = '6f1e2a0c-3b9d-4c8e-9a7f-1d2c3b4a5e6f';

describe('apply-shared-edits tool', () => {
  const client = {} as DataClient;
  const tool = createApplySharedEditsTool(client);
  const extra = {} as Parameters<typeof tool.handler>[1];
  const parse = (args: unknown) =>
    z.object(tool.inputSchema as z.ZodRawShape).parse(args);

  const ops = [
    {
      op: 'update-authority',
      uuid: UUID,
      set: { definition: 'New.' },
      expect: { definition: 'Old.' },
      affected: { works: [] },
    },
  ];

  beforeEach(() => jest.clearAllMocks());

  it('is a destructive write tool', () => {
    expect(tool.name).toBe('apply-shared-edits');
    expect(tool.annotations?.readOnlyHint).toBe(false);
    expect(tool.annotations?.destructiveHint).toBe(true);
  });

  it('asks for editor.admin and refuses without it, before any read', async () => {
    mockedHasPermission.mockResolvedValue(false);

    const result = await tool.handler(
      parse({ ops, dryRun: true }) as never,
      extra,
    );

    expect(mockedHasPermission).toHaveBeenCalledWith({
      client,
      permission: 'editor.admin',
    });
    expect(mockedApply).not.toHaveBeenCalled();
    expect(result.isError).toBe(true);
    expect((result.content[0] as { text: string }).text).toContain(
      'editor.admin',
    );
  });

  it('passes the ops to the data layer and returns its result', async () => {
    mockedHasPermission.mockResolvedValue(true);
    const done = { success: true, dryRun: false, notice: 'n', ops: [] };
    mockedApply.mockResolvedValue(done as never);

    const result = await tool.handler(parse({ ops }) as never, extra);

    expect(mockedApply).toHaveBeenCalledWith({
      client,
      ops: [{ ...ops[0], affected: { works: [] } }],
      dryRun: undefined,
    });
    expect(result.isError).toBeUndefined();
    expect(JSON.parse((result.content[0] as { text: string }).text)).toEqual(
      done,
    );
  });

  it('reports a refusal from the data layer as an error with its body', async () => {
    mockedHasPermission.mockResolvedValue(true);
    const refused = {
      success: false,
      reason: 'stale',
      error: 'Nothing was saved: expected definition …',
      field: 'definition',
      outcomeUnknown: false,
    };
    mockedApply.mockResolvedValue(refused as never);

    const result = await tool.handler(parse({ ops }) as never, extra);

    expect(result.isError).toBe(true);
    expect(JSON.parse((result.content[0] as { text: string }).text)).toEqual(
      refused,
    );
  });

  it('passes on an affected list sent as its uuids alone', async () => {
    mockedHasPermission.mockResolvedValue(true);
    mockedApply.mockResolvedValue({ success: true } as never);
    const affected = { entries: [UUID], creators: [] };

    await tool.handler(
      parse({ ops: [{ ...ops[0], affected }] }) as never,
      extra,
    );

    expect(mockedApply.mock.calls[0][0].ops[0].affected).toEqual(affected);
  });

  it('refuses a field the op does not have', () => {
    expect(() =>
      parse({
        ops: [{ op: 'update-name', uuid: UUID, set: { headword: 'x' } }],
      }),
    ).toThrow();
  });
});
