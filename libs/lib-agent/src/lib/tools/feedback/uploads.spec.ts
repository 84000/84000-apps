/**
 * @jest-environment node
 */
import type { FeedbackFile } from './files';
import type { LinearFeedbackConfig } from './linear';
import {
  attachFeedbackFiles,
  feedbackAssetExists,
  requestFeedbackUpload,
} from './uploads';

const GRAPHQL = 'https://linear.test/graphql';

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });

const file = (filename: string, contentType = 'text/plain'): FeedbackFile => ({
  filename,
  contentType,
  assetUrl: `https://uploads.linear.test/${filename}`,
});

type Call = { url: string; init: RequestInit; body?: Record<string, any> };

/** A fake Linear: GraphQL by operation name, assets by URL. */
function fakeLinear(
  over: {
    asset?: (url: string, method?: string) => Response | Promise<Response>;
    fileUpload?: unknown;
    attach?: (filename: string) => unknown;
    issue?: unknown;
    update?: unknown;
  } = {},
) {
  const calls: Call[] = [];
  const fetchMock = jest.fn(async (input: RequestInfo | URL, init = {}) => {
    const url = String(input);
    if (url !== GRAPHQL) {
      calls.push({ url, init });
      return over.asset
        ? over.asset(url, init.method)
        : new Response(null, { status: 200 });
    }
    const body = JSON.parse(init.body as string);
    calls.push({ url, init, body });
    const { query, variables } = body;
    if (query.includes('fileUpload')) {
      return json(
        over.fileUpload ?? {
          data: {
            fileUpload: {
              success: true,
              uploadFile: {
                uploadUrl: `https://upload.test/${variables.filename}`,
                assetUrl: `https://uploads.linear.test/${variables.filename}`,
                headers: [
                  { key: 'Content-Type', value: variables.contentType },
                  {
                    key: 'x-goog-content-length-range',
                    value: `${variables.size},${variables.size}`,
                  },
                ],
              },
            },
          },
        },
      );
    }
    if (query.includes('attachmentCreate')) {
      return json(
        over.attach?.(variables.input.title) ?? {
          data: { attachmentCreate: { success: true } },
        },
      );
    }
    if (query.includes('issueUpdate')) {
      return json(over.update ?? { data: { issueUpdate: { success: true } } });
    }
    if (query.includes('FeedbackIssueFiles')) {
      return json({ data: { issue: over.issue ?? null } });
    }
    throw new Error(`unexpected query ${query}`);
  });
  const config = {
    apiKey: 'key',
    endpoint: GRAPHQL,
    fetch: fetchMock as unknown as typeof fetch,
  } as LinearFeedbackConfig & { apiKey: string };
  const ops = (name: string) =>
    calls.filter((c) => c.body?.query.includes(name));
  const assets = () => calls.filter((c) => c.url !== GRAPHQL);
  return { config, calls, ops, assets };
}

const issue = (files: FeedbackFile[], duplicate = false) => ({
  id: 'issue-uuid',
  description: 'BODY',
  duplicate,
  files,
});

beforeEach(() =>
  jest.spyOn(console, 'error').mockImplementation(() => undefined),
);
afterEach(() => jest.restoreAllMocks());

describe('requestFeedbackUpload', () => {
  const request = { filename: 'a.png', contentType: 'image/png', size: 5 };

  it('returns the signed URL, asset URL and headers verbatim', async () => {
    const linear = fakeLinear();

    const target = await requestFeedbackUpload(linear.config, request);

    expect(target).toEqual({
      uploadUrl: 'https://upload.test/a.png',
      assetUrl: 'https://uploads.linear.test/a.png',
      headers: {
        'Content-Type': 'image/png',
        'x-goog-content-length-range': '5,5',
      },
    });
    expect(linear.ops('fileUpload')[0].body?.variables).toEqual(request);
  });

  it('is undefined when Linear does not issue a URL', async () => {
    const linear = fakeLinear({
      fileUpload: { data: { fileUpload: { success: false } } },
    });

    expect(await requestFeedbackUpload(linear.config, request)).toBeUndefined();
  });

  it('is undefined when Linear errors', async () => {
    const linear = fakeLinear({ fileUpload: { errors: [{ message: 'x' }] } });

    expect(await requestFeedbackUpload(linear.config, request)).toBeUndefined();
  });
});

describe('feedbackAssetExists', () => {
  const url = 'https://uploads.linear.test/a.png';

  it('reads the asset with HEAD and the server key', async () => {
    const linear = fakeLinear();

    expect(await feedbackAssetExists(linear.config, url)).toBe(true);
    expect(linear.assets()).toHaveLength(1);
    expect(linear.assets()[0].init).toMatchObject({
      method: 'HEAD',
      headers: { Authorization: 'key' },
    });
  });

  it('falls back to GET when HEAD is refused', async () => {
    const linear = fakeLinear({
      asset: (_, method) =>
        new Response(method === 'HEAD' ? null : 'bytes', {
          status: method === 'HEAD' ? 403 : 200,
        }),
    });

    expect(await feedbackAssetExists(linear.config, url)).toBe(true);
    expect(linear.assets().map((c) => c.init.method)).toEqual(['HEAD', 'GET']);
  });

  it('is false when the asset is missing', async () => {
    const linear = fakeLinear({
      asset: () => new Response(null, { status: 404 }),
    });

    expect(await feedbackAssetExists(linear.config, url)).toBe(false);
  });

  it('is false when the request fails', async () => {
    const linear = fakeLinear({
      asset: () => Promise.reject(new Error('reset')),
    });

    expect(await feedbackAssetExists(linear.config, url)).toBe(false);
  });
});

describe('attachFeedbackFiles', () => {
  it('attaches each file under its name without uploading anything', async () => {
    const linear = fakeLinear();

    const result = await attachFeedbackFiles(
      linear.config,
      issue([file('run.log')]),
    );

    expect(result).toEqual({
      attached: ['run.log'],
      notAttached: [],
      notShownInline: [],
    });
    expect(linear.ops('attachmentCreate')[0].body?.variables).toEqual({
      input: {
        issueId: 'issue-uuid',
        title: 'run.log',
        url: 'https://uploads.linear.test/run.log',
      },
    });
    expect(linear.ops('fileUpload')).toHaveLength(0);
    expect(linear.assets()).toHaveLength(0);
    expect(linear.ops('issueUpdate')).toHaveLength(0);
  });

  it('shows images inline below the body', async () => {
    const linear = fakeLinear();

    await attachFeedbackFiles(
      linear.config,
      issue([file('a [1].png', 'image/png'), file('b.pdf', 'application/pdf')]),
    );

    expect(linear.ops('issueUpdate')[0].body?.variables).toEqual({
      id: 'issue-uuid',
      input: {
        description:
          'BODY\n\n## Attached images\n\n![a \\[1\\].png](https://uploads.linear.test/a [1].png)',
      },
    });
  });

  it('reports a file that failed to attach and still attaches the rest', async () => {
    const linear = fakeLinear({
      attach: (filename) =>
        filename === 'bad.txt'
          ? { data: { attachmentCreate: { success: false } } }
          : undefined,
    });

    const result = await attachFeedbackFiles(
      linear.config,
      issue([file('bad.txt'), file('good.txt')]),
    );

    expect(result.attached).toEqual(['good.txt']);
    expect(result.notAttached).toEqual(['bad.txt']);
  });

  it('reports images that could not be shown inline', async () => {
    const linear = fakeLinear({
      update: { data: { issueUpdate: { success: false } } },
    });

    const result = await attachFeedbackFiles(
      linear.config,
      issue([file('a.png', 'image/png')]),
    );

    expect(result).toEqual({
      attached: ['a.png'],
      notAttached: [],
      notShownInline: ['a.png'],
    });
  });

  it('does not attach again what an already filed report carries', async () => {
    const shown = 'https://uploads.linear.test/first/old.png';
    const linear = fakeLinear({
      issue: {
        description: `BODY\n\n## Attached images\n\n![old.png](${shown})`,
        attachments: { nodes: [{ title: 'old.png', url: shown }] },
      },
    });

    const result = await attachFeedbackFiles(
      linear.config,
      issue([file('old.png', 'image/png'), file('new.png', 'image/png')], true),
    );

    expect(result.attached).toEqual(['old.png', 'new.png']);
    expect(linear.ops('attachmentCreate')).toHaveLength(1);
    expect(linear.ops('issueUpdate')[0].body?.variables.input).toEqual({
      description: `BODY\n\n## Attached images\n\n![old.png](${shown})\n\n![new.png](https://uploads.linear.test/new.png)`,
    });
  });

  it('attaches nothing to an already filed report it cannot read', async () => {
    const linear = fakeLinear({ issue: null });

    const result = await attachFeedbackFiles(
      linear.config,
      issue([file('a.png', 'image/png')], true),
    );

    expect(result.notAttached).toEqual(['a.png']);
    expect(linear.ops('attachmentCreate')).toHaveLength(0);
    expect(linear.ops('issueUpdate')).toHaveLength(0);
  });
});
