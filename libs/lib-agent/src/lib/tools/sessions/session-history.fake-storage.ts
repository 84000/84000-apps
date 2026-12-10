import { z } from 'zod';
import type { DataClient } from '@eightyfourthousand/data-access';
import type { McpToolDefinition } from '../../types';

/**
 * Test support for the session-history specs: an in-memory stand-in for the
 * Supabase storage client (the one boundary these tools reach storage through)
 * and a driver that calls a tool the way the MCP server does. No jest globals
 * here, so the file stays out of the way of the library build.
 */

type StorageError = { message: string; status?: number; statusCode?: string };
const notFound = (): StorageError => ({
  message: 'Object not found',
  status: 404,
});
const exists409 = (): StorageError => ({
  message: 'The resource already exists',
  status: 409,
  statusCode: '409',
});
const denied = (): StorageError => ({
  message: 'new row violates row-level security policy',
  status: 400,
  statusCode: '403',
});

const BUCKET = 'translation-sessions';
const ARCHIVE = 'archive/';

export const blobText = (body: unknown): Promise<string> => {
  if (typeof body === 'string') return Promise.resolve(body);
  const blob = body as Blob;
  if (typeof blob.text === 'function') return blob.text();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsText(blob);
  });
};

export class FakeStorage {
  readonly files = new Map<string, { content: string; seq: number }>();
  /** Every signed upload URL handed out, by path. */
  readonly signedUploads: string[] = [];
  /** Attempts to change or delete something under `archive/`. */
  readonly archiveViolations: { op: string; path: string }[] = [];
  /** Make `list` fail for prefixes this accepts. */
  failList?: (prefix: string) => boolean;
  /** Make `download` fail (not as a 404) for paths this accepts. */
  failDownload?: (path: string) => boolean;
  /** How many `list` calls were made. */
  listCalls = 0;

  private seq = 0;

  /** Writes directly: seeding, or the client's PUT after a save. */
  put(path: string, content: string) {
    this.files.set(path, { content, seq: ++this.seq });
  }

  get(path: string) {
    return this.files.get(path)?.content;
  }

  paths(prefix = '') {
    return [...this.files.keys()].filter((p) => p.startsWith(prefix)).sort();
  }

  snapshotArchive() {
    return JSON.stringify(
      this.paths(ARCHIVE).map((p) => [p, this.files.get(p)?.content]),
    );
  }

  private checkBucket(bucket: string) {
    if (bucket !== BUCKET) throw new Error(`Unexpected bucket ${bucket}`);
  }

  private list = async (
    prefix: string,
    options: {
      limit?: number;
      offset?: number;
      search?: string;
      sortBy?: { column?: string; order?: string };
    } = {},
  ) => {
    this.listCalls += 1;
    const base = prefix.replace(/\/+$/, '');
    if (this.failList?.(base)) {
      return {
        data: null,
        error: { message: 'Simulated listing failure', status: 500 },
      };
    }

    const children = new Map<string, { id: string | null; seq: number }>();
    for (const [path, file] of this.files) {
      const rest = base
        ? path.startsWith(`${base}/`)
          ? path.slice(base.length + 1)
          : undefined
        : path;
      if (rest === undefined || !rest) continue;
      const slash = rest.indexOf('/');
      const name = slash === -1 ? rest : rest.slice(0, slash);
      const prior = children.get(name);
      children.set(name, {
        id: slash === -1 ? `id:${path}` : null,
        seq: Math.max(prior?.seq ?? 0, file.seq),
      });
    }

    let rows = [...children.entries()].map(([name, c]) => ({
      name,
      id: c.id,
      seq: c.seq,
      created_at: new Date(c.seq * 1000).toISOString(),
      updated_at: new Date(c.seq * 1000).toISOString(),
    }));
    if (options.search) {
      rows = rows.filter((r) => r.name.startsWith(options.search as string));
    }

    const column = options.sortBy?.column ?? 'name';
    const sign = options.sortBy?.order === 'desc' ? -1 : 1;
    rows.sort((a, b) =>
      column === 'name'
        ? sign * (a.name < b.name ? -1 : a.name > b.name ? 1 : 0)
        : sign * (a.seq - b.seq),
    );

    // Storage's default page is 100 rows, and it says nothing when it cuts.
    const offset = options.offset ?? 0;
    const limit = options.limit ?? 100;
    return {
      data: rows.slice(offset, offset + limit),
      error: null,
    };
  };

  private bucketApi = () => ({
    list: this.list,

    exists: async (path: string) => ({
      data: this.files.has(path),
      error: null,
    }),

    copy: async (from: string, to: string) => {
      const source = this.files.get(from);
      if (!source) return { data: null, error: notFound() };
      if (this.files.has(to)) {
        if (to.startsWith(ARCHIVE)) {
          this.archiveViolations.push({ op: 'copy-over', path: to });
        }
        return { data: null, error: exists409() };
      }
      this.put(to, source.content);
      return { data: { path: to }, error: null };
    },

    upload: async (
      path: string,
      body: unknown,
      options: { upsert?: boolean } = {},
    ) => {
      const present = this.files.has(path);
      if (present && path.startsWith(ARCHIVE)) {
        this.archiveViolations.push({ op: 'overwrite', path });
        return { data: null, error: denied() };
      }
      if (present && !options.upsert) {
        return { data: null, error: exists409() };
      }
      this.put(path, await blobText(body));
      return { data: { path }, error: null };
    },

    download: async (path: string) => {
      if (this.failDownload?.(path)) {
        return {
          data: null,
          error: { message: 'Simulated read failure', status: 500 },
        };
      }
      const file = this.files.get(path);
      if (!file) return { data: null, error: notFound() };
      return { data: { text: async () => file.content }, error: null };
    },

    createSignedUploadUrl: async (path: string) => {
      this.signedUploads.push(path);
      return {
        data: {
          signedUrl: `https://fake.storage/upload/${path}?token=t${this.signedUploads.length}`,
          token: `t${this.signedUploads.length}`,
          path,
        },
        error: null,
      };
    },

    createSignedUrl: async (path: string) => {
      if (!this.files.has(path)) return { data: null, error: notFound() };
      return {
        data: { signedUrl: `https://fake.storage/sign/${path}?token=x` },
        error: null,
      };
    },

    remove: async (paths: string[]) => {
      const removed: { name: string }[] = [];
      for (const path of paths) {
        if (path.startsWith(ARCHIVE)) {
          this.archiveViolations.push({ op: 'remove', path });
          continue;
        }
        if (this.files.delete(path)) removed.push({ name: path });
      }
      return { data: removed, error: null };
    },
  });

  readonly client = {
    storage: {
      from: (bucket: string) => {
        this.checkBucket(bucket);
        return this.bucketApi();
      },
    },
  } as unknown as DataClient;
}

export type ToolResult = {
  isError?: boolean;
  content: { type: string; text?: string }[];
};

/**
 * Calls a tool as the MCP server does: arguments are validated against the
 * tool's published input schema first (a refusal there is an error result),
 * then the handler runs on the parsed arguments.
 */
export const invoke = async (
  tool: McpToolDefinition,
  args: Record<string, unknown>,
): Promise<ToolResult> => {
  const parsed = z.object(tool.inputSchema as z.ZodRawShape).safeParse(args);
  if (!parsed.success) {
    return {
      isError: true,
      content: [
        {
          type: 'text',
          text: `Invalid arguments: ${parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')}`,
        },
      ],
    };
  }
  return (await tool.handler(parsed.data as never, {} as never)) as ToolResult;
};

export const textOf = (result: ToolResult) => result.content[0]?.text ?? '';
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const jsonOf = <T = Record<string, any>>(result: ToolResult): T =>
  JSON.parse(textOf(result)) as T;

export type HistoryEntry = {
  timestamp: string;
  stage: string;
  userUuid: string;
  model?: { name: string; version?: string };
  summary: string;
  files: {
    filename: string;
    contentType: string;
    role: string;
    previousVersionPath?: string;
  }[];
  manifestPath?: string;
};
export type HistoryResult = {
  toh: string;
  stage?: string;
  entries: HistoryEntry[];
  markdown: string;
};

export const NO_SUMMARY = 'No summary recorded';

/** Seeds a save the way it was stored before summaries existed. */
export const manifestJson = (m: {
  toh: string;
  stage: string;
  timestamp: string;
  userUuid: string;
  files: { filename: string; contentType: string; role: string }[];
  model?: { name: string; version?: string };
  workUuid?: string;
  summary?: string;
}) => JSON.stringify(m, null, 2);

/** `archive/<path>/<YYYYMMDDTHHMMSSZ><ext>` as the archive lays it out. */
export const archiveKey = (path: string, at: Date, ext: string) =>
  `archive/${path}/${at
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d+Z$/, 'Z')}${ext}`;

export type SaveFile = { filename: string; role?: 'primary' | 'supporting' };
export type Upload = {
  path: string;
  filename: string;
  contentType: string;
  uploadUrl: string;
  archivedPath?: string;
};

/**
 * Drives both tools against one fake store. `save` is a write-session-documents
 * call followed by the client PUT of each file (which is what puts bytes in the
 * store), `history` and `read` are read-session-documents calls.
 */
let version = 0;

/** Only the clock: promises and timers stay real while `Date` is controlled. */
export const FAKE_DATE_ONLY = [
  'nextTick',
  'setImmediate',
  'clearImmediate',
  'setTimeout',
  'clearTimeout',
  'setInterval',
  'clearInterval',
  'queueMicrotask',
  'performance',
] as const;

export const createHarness = ({
  storage,
  writeTool,
  readTool,
}: {
  storage: FakeStorage;
  writeTool: McpToolDefinition;
  readTool: McpToolDefinition;
}) => {
  const save = async (
    args: {
      toh?: string;
      stage?: string;
      files: SaveFile[];
      model?: { name: string; version?: string };
      summary?: string;
    },
    options: { put?: boolean; contents?: Record<string, string> } = {},
  ) => {
    const result = await invoke(writeTool, {
      toh: 'toh345',
      stage: 'stage1',
      ...args,
    });
    if (result.isError) return { result, uploads: [] as Upload[] };
    const body = jsonOf<{ uploads: Upload[] }>(result);
    version += 1;
    if (options.put !== false) {
      for (const upload of body.uploads) {
        storage.put(
          upload.path,
          options.contents?.[upload.filename] ??
            `content v${version} of ${upload.filename}`,
        );
      }
    }
    return { result, uploads: body.uploads };
  };

  const history = (args: Record<string, unknown> = {}) =>
    invoke(readTool, { toh: 'toh345', history: true, ...args });

  const read = (args: Record<string, unknown>) =>
    invoke(readTool, { toh: 'toh345', ...args });

  return { save, history, read };
};
