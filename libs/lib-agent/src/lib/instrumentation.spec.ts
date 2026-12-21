import { z } from 'zod';
import type { McpToolDefinition } from './types';
import { toolCallProperties } from './instrumentation';

const tool = (name: string, readOnlyHint?: boolean): McpToolDefinition => ({
  name,
  description: name,
  inputSchema: {
    workUuid: z.string(),
    toh: z.string().optional(),
    dryRun: z.boolean().optional(),
  },
  ...(readOnlyHint !== undefined && { annotations: { readOnlyHint } }),
  handler: async () => ({ content: [] }),
});

const properties = toolCallProperties([
  tool('read', true),
  tool('write', false),
  tool('unannotated'),
  {
    name: 'no-args',
    description: 'no-args',
    inputSchema: {},
    annotations: { readOnlyHint: false },
    handler: async () => ({ content: [] }),
  },
]);

const ok = { content: [{ type: 'text', text: 'fine' }] };
const failed = (text: string) => ({
  isError: true,
  content: [{ type: 'text', text }],
});

const UUID = '3f0c1c52-8a55-4a0e-9d57-5b0a6d3c9f11';

describe('toolCallProperties', () => {
  it('marks tools annotated readOnlyHint: false as writes', () => {
    expect(
      properties({ toolName: 'write', arguments: {}, result: ok }),
    ).toEqual({ is_write: true });
    expect(properties({ toolName: 'read', arguments: {}, result: ok })).toEqual(
      { is_write: false },
    );
    expect(
      properties({ toolName: 'unannotated', arguments: {}, result: ok }),
    ).toEqual({ is_write: false });
    expect(
      properties({ toolName: 'unknown', arguments: {}, result: ok }),
    ).toEqual({ is_write: false });
  });

  it('reports a boolean dryRun', () => {
    expect(
      properties({
        toolName: 'write',
        arguments: { dryRun: true },
        result: ok,
      }),
    ).toEqual({ is_write: true, dry_run: true });
    expect(
      properties({
        toolName: 'write',
        arguments: { dryRun: false },
        result: ok,
      }),
    ).toEqual({ is_write: true, dry_run: false });
    expect(
      properties({
        toolName: 'write',
        arguments: { dryRun: 'yes' },
        result: ok,
      }),
    ).toEqual({ is_write: true });
  });

  it('reports a work uuid and toh only in identifier form', () => {
    expect(
      properties({
        toolName: 'read',
        arguments: { workUuid: UUID, toh: 'Toh 1069-1073' },
        result: ok,
      }),
    ).toEqual({ is_write: false, work_uuid: UUID, toh: 'Toh 1069-1073' });
    expect(
      properties({
        toolName: 'read',
        arguments: { workUuid: 'translation text', toh: 'the sutra of light' },
        result: ok,
      }),
    ).toEqual({ is_write: false });
  });

  it('ignores arguments the tool does not declare, which never reach it', () => {
    expect(
      properties({
        toolName: 'no-args',
        arguments: { dryRun: true, workUuid: UUID, toh: 'toh1' },
        result: ok,
      }),
    ).toEqual({ is_write: true });
  });

  it('never reports another argument or the result text', () => {
    const sent = properties({
      toolName: 'read',
      arguments: { text: 'secret passage', token: 'secret token' },
      result: { content: [{ type: 'text', text: 'secret result' }] },
    });

    expect(JSON.stringify(sent)).not.toContain('secret');
  });

  it("reports a failed result's JSON reason code as its status", () => {
    expect(
      properties({
        toolName: 'write',
        arguments: {},
        result: failed(
          JSON.stringify({ reason: 'policy-conflict', policy: 'secret text' }),
        ),
      }),
    ).toEqual({ is_write: true, status: 'policy-conflict' });
  });

  it('reports a bare error status when the failure has no reason code', () => {
    for (const text of [
      'Passage not found: secret text',
      '{ not json',
      JSON.stringify({ reason: 'a reason with spaces and secret text' }),
      JSON.stringify({ message: 'secret text' }),
    ]) {
      expect(
        properties({ toolName: 'read', arguments: {}, result: failed(text) }),
      ).toEqual({ is_write: false, status: 'error' });
    }
    expect(
      properties({
        toolName: 'read',
        arguments: {},
        result: { isError: true },
      }),
    ).toEqual({ is_write: false, status: 'error' });
  });
});
