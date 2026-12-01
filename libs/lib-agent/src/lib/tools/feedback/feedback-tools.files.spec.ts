/**
 * @jest-environment node
 */
import type { DataClient } from '@eightyfourthousand/data-access';
import { hasPermission } from '@eightyfourthousand/data-access';
import {
  createFeedbackTools,
  FEEDBACK_TOOL_NAMES,
  PREPARE_FEEDBACK_UPLOAD_TOOL_NAME,
} from './index';
import type { LinearFeedbackConfig } from './linear';
import { signUploadId } from './files';

jest.mock('@eightyfourthousand/data-access', () => ({
  hasPermission: jest.fn(),
}));

const GRAPHQL = 'https://linear.test/graphql';
const KEY = 'lin_api_secret';

const json = (body: unknown) =>
  new Response(JSON.stringify(body), {
    headers: { 'Content-Type': 'application/json' },
  });

const argsFor = {
  feature: { title: 'T', problem: 'P', desiredOutcome: 'D' },
  bug: { title: 'T', whatHappened: 'W', expected: 'E', stepsToReproduce: '1.' },
  feedback: { title: 'T', feedback: 'F' },
} as const;
type Kind = keyof typeof argsFor;
const kinds = Object.keys(argsFor) as Kind[];

describe('feedback tools with files', () => {
  /** Assets whose bytes were PUT, by asset URL. */
  const uploaded = new Set<string>();
  let failAttach = false;
  const operations: { query: string; variables: Record<string, any> }[] = [];
  const assetReads: { url: string; init: RequestInit }[] = [];
  const fetchMock = jest.fn(async (input: RequestInfo | URL, init = {}) => {
    const url = String(input);
    if (url !== GRAPHQL) {
      assetReads.push({ url, init });
      return new Response(null, { status: uploaded.has(url) ? 200 : 404 });
    }
    const body = JSON.parse(init.body as string);
    operations.push(body);
    if (body.query.includes('issueCreate')) {
      return json({
        data: {
          issueCreate: {
            success: true,
            issue: { identifier: 'AIT-9', url: 'https://linear.test/AIT-9' },
          },
        },
      });
    }
    if (body.query.includes('fileUpload')) {
      const { filename, size } = body.variables;
      return json({
        data: {
          fileUpload: {
            success: true,
            uploadFile: {
              uploadUrl: `https://upload.test/${filename}?sig=1`,
              assetUrl: `https://uploads.linear.test/${filename}`,
              headers: [
                {
                  key: 'x-goog-content-length-range',
                  value: `${size},${size}`,
                },
              ],
            },
          },
        },
      });
    }
    if (body.query.includes('attachmentCreate')) {
      return json({ data: { attachmentCreate: { success: !failAttach } } });
    }
    if (body.query.includes('issueUpdate')) {
      return json({ data: { issueUpdate: { success: true } } });
    }
    throw new Error(`unexpected ${body.query}`);
  });
  const linear = {
    apiKey: KEY,
    endpoint: GRAPHQL,
    fetch: fetchMock as unknown as typeof fetch,
    teamId: 'team',
    stateId: 'state',
    labelIds: { feature: 'lf', bug: 'lb', feedback: 'lfb' },
  } as LinearFeedbackConfig;
  const submitter = { userId: 'u', email: 'e@84000.co' };
  const tools = createFeedbackTools({
    client: {} as DataClient,
    submitter,
    linear,
  });
  const tool = (name: string) => {
    const found = tools.find((t) => t.name === name);
    if (!found) throw new Error(`no tool ${name}`);
    return found;
  };
  const extra = {} as Parameters<(typeof tools)[number]['handler']>[1];
  const textOf = (result: { content?: unknown[] }) =>
    (result.content?.[0] as { text: string }).text;
  const named = (name: string) =>
    operations.filter((o) => o.query.includes(name));

  const prepare = (args: Record<string, unknown>) =>
    tool(PREPARE_FEEDBACK_UPLOAD_TOOL_NAME).handler(args, extra);
  /** Requests a URL for a file and, unless told not to, "PUTs" it. */
  const upload = async (
    filename: string,
    contentType = 'image/png',
    { put = true } = {},
  ) => {
    const result = await prepare({ filename, contentType, size: 5 });
    const { uploadId } = JSON.parse(textOf(result));
    if (put) uploaded.add(`https://uploads.linear.test/${filename}`);
    return uploadId as string;
  };
  const call = (kind: Kind, files?: string[]) =>
    tool(FEEDBACK_TOOL_NAMES[kind]).handler({ ...argsFor[kind], files }, extra);

  beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    jest.mocked(hasPermission).mockResolvedValue(true);
    operations.length = 0;
    assetReads.length = 0;
    uploaded.clear();
    failAttach = false;
  });

  describe(PREPARE_FEEDBACK_UPLOAD_TOOL_NAME, () => {
    it('returns the signed URL, headers, expiry and an upload id, never the key', async () => {
      const result = await prepare({
        filename: 'shot.png',
        contentType: 'image/png',
        size: 5,
      });

      expect(result.isError).toBeUndefined();
      const body = JSON.parse(textOf(result));
      expect(body).toEqual({
        uploadId: expect.any(String),
        uploadUrl: 'https://upload.test/shot.png?sig=1',
        method: 'PUT',
        headers: { 'x-goog-content-length-range': '5,5' },
        expiresInSeconds: 60,
      });
      expect(textOf(result)).not.toContain(KEY);
      expect(named('fileUpload')[0].variables).toEqual({
        filename: 'shot.png',
        contentType: 'image/png',
        size: 5,
      });
    });

    it('refuses without harness.read and issues no URL', async () => {
      jest.mocked(hasPermission).mockResolvedValue(false);

      const result = await prepare({
        filename: 'shot.png',
        contentType: 'image/png',
        size: 5,
      });

      expect(result.isError).toBe(true);
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it.each([
      ['a disallowed type', { contentType: 'application/zip', size: 5 }],
      ['a file over 10 MB', { contentType: 'image/png', size: 10485761 }],
    ])('refuses %s, naming the file, and issues no URL', async (_, args) => {
      const result = await prepare({ filename: 'x.bin', ...args });

      expect(result.isError).toBe(true);
      expect(textOf(result)).toContain('"x.bin"');
      expect(fetchMock).not.toHaveBeenCalled();
    });
  });

  it.each(kinds)('%s takes an optional files list', (kind) => {
    const files = (
      tool(FEEDBACK_TOOL_NAMES[kind]).inputSchema as Record<
        string,
        { isOptional(): boolean }
      >
    )['files'];

    expect(files.isOptional()).toBe(true);
  });

  it.each(kinds)(
    '%s attaches files and names them in the result',
    async (kind) => {
      const ids = [
        await upload('shot.png'),
        await upload('log.txt', 'text/plain'),
      ];
      operations.length = 0;

      const result = await call(kind, ids);

      expect(result.isError).toBeUndefined();
      expect(JSON.parse(textOf(result))).toEqual({
        ok: true,
        identifier: 'AIT-9',
        url: 'https://linear.test/AIT-9',
        attachedFiles: ['shot.png', 'log.txt'],
      });
      expect(named('issueCreate')).toHaveLength(1);
      expect(named('issueCreate')[0].variables.input).toMatchObject({
        teamId: 'team',
        stateId: 'state',
      });
      expect(
        named('attachmentCreate').map((o) => o.variables.input.title),
      ).toEqual(['shot.png', 'log.txt']);
      expect(named('issueUpdate')[0].variables.input.description).toMatch(
        /## Attached images\n\n!\[shot\.png\]\(https:\/\/uploads\.linear\.test\/shot\.png\)$/,
      );
      expect(assetReads.map((r) => r.init.headers)).toEqual([
        { Authorization: KEY },
        { Authorization: KEY },
      ]);
    },
  );

  it('returns exactly what it did before when no files are sent', async () => {
    const result = await call('feedback');

    expect(JSON.parse(textOf(result))).toEqual({
      ok: true,
      identifier: 'AIT-9',
      url: 'https://linear.test/AIT-9',
    });
    expect(operations.map((o) => o.query.includes('issueCreate'))).toEqual([
      true,
    ]);
  });

  it('refuses more than five files, naming the limit, and files nothing', async () => {
    const id = await upload('shot.png');
    fetchMock.mockClear();

    const result = await call('bug', Array(6).fill(id));

    expect(result.isError).toBe(true);
    expect(textOf(result)).toContain('at most 5');
    expect(textOf(result)).toContain('Nothing was filed');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('refuses an unknown id and files nothing', async () => {
    const result = await call('bug', ['not-an-upload-id']);

    expect(result.isError).toBe(true);
    expect(textOf(result)).toContain('File 1');
    expect(named('issueCreate')).toHaveLength(0);
  });

  it("refuses another user's id the same way", async () => {
    const theirs = signUploadId(KEY, {
      userId: 'someone-else',
      filename: 'shot.png',
      contentType: 'image/png',
      assetUrl: 'https://uploads.linear.test/shot.png',
    });
    uploaded.add('https://uploads.linear.test/shot.png');
    const unknown = await call('bug', ['not-an-upload-id']);

    const result = await call('bug', [theirs]);

    expect(result.isError).toBe(true);
    expect(textOf(result)).toBe(textOf(unknown));
    expect(named('issueCreate')).toHaveLength(0);
  });

  it('refuses a file whose bytes never arrived, naming it, and files nothing', async () => {
    const ok = await upload('shot.png');
    const missing = await upload('log.txt', 'text/plain', { put: false });

    const result = await call('bug', [ok, missing]);

    expect(result.isError).toBe(true);
    expect(textOf(result)).toContain('"log.txt"');
    expect(textOf(result)).toContain('Nothing was filed');
    expect(named('issueCreate')).toHaveLength(0);
  });

  it('returns the issue, unmarked as an error, when attaching fails', async () => {
    const id = await upload('shot.png');
    failAttach = true;

    const result = await call('bug', [id]);

    expect(result.isError).toBeUndefined();
    expect(JSON.parse(textOf(result))).toMatchObject({
      ok: true,
      identifier: 'AIT-9',
      url: 'https://linear.test/AIT-9',
      attachedFiles: [],
      notAttachedFiles: ['shot.png'],
    });
    expect(named('issueCreate')).toHaveLength(1);
  });
});
