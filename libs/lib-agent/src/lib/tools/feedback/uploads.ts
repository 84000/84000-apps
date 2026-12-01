import { isFeedbackImage, type FeedbackFile } from './files';
import {
  DEFAULT_TIMEOUT_MS,
  linearRequest,
  type AuthedLinearConfig,
} from './linear';

/** What became of each file, by name. */
export interface AttachFeedbackFilesResult {
  attached: string[];
  notAttached: string[];
  /** Images attached but missing from the description. */
  notShownInline: string[];
}

const IMAGES_HEADING = '## Attached images';

const FILE_UPLOAD_MUTATION = `mutation FeedbackFileUpload($contentType: String!, $filename: String!, $size: Int!) {
  fileUpload(contentType: $contentType, filename: $filename, size: $size) {
    success
    uploadFile { uploadUrl assetUrl headers { key value } }
  }
}`;

const ATTACHMENT_CREATE_MUTATION = `mutation FeedbackAttachmentCreate($input: AttachmentCreateInput!) {
  attachmentCreate(input: $input) { success }
}`;

const ISSUE_UPDATE_MUTATION = `mutation FeedbackIssueUpdate($id: String!, $input: IssueUpdateInput!) {
  issueUpdate(id: $id, input: $input) { success }
}`;

const ISSUE_FILES_QUERY = `query FeedbackIssueFiles($id: String!) {
  issue(id: $id) { description attachments { nodes { title url } } }
}`;

type UploadFile = {
  uploadUrl?: string;
  assetUrl?: string;
  headers?: { key: string; value: string }[];
};

/** A signed URL to PUT one file's bytes to, and where the asset will be. */
export type FeedbackUploadTarget = {
  uploadUrl: string;
  assetUrl: string;
  headers: Record<string, string>;
};

/**
 * Asks Linear for a signed upload URL. Its headers, which fix the size, must be
 * sent verbatim. Undefined when Linear refuses or cannot be reached.
 */
export async function requestFeedbackUpload(
  config: AuthedLinearConfig,
  file: { filename: string; contentType: string; size: number },
): Promise<FeedbackUploadTarget | undefined> {
  const requested = await linearRequest(config, FILE_UPLOAD_MUTATION, file);
  const payload = requested.ok
    ? (requested.data['fileUpload'] as
        | { success?: boolean; uploadFile?: UploadFile }
        | null
        | undefined)
    : undefined;
  const target = payload?.success ? payload.uploadFile : undefined;
  if (!target?.uploadUrl || !target.assetUrl) {
    console.error(
      `Linear feedback upload URL for ${JSON.stringify(file.filename)} was not issued: ${
        requested.ok ? 'fileUpload returned no upload URL' : requested.detail
      }`,
    );
    return undefined;
  }
  const headers: Record<string, string> = {};
  for (const { key, value } of target.headers ?? []) headers[key] = value;
  return { uploadUrl: target.uploadUrl, assetUrl: target.assetUrl, headers };
}

/**
 * Whether the bytes of an uploaded asset exist, read with the server's key.
 * Tries HEAD first; when that is not answered with success (a redirect to a
 * URL signed for GET refuses HEAD), falls back to GET and drops the body.
 */
export async function feedbackAssetExists(
  config: AuthedLinearConfig,
  assetUrl: string,
): Promise<boolean> {
  const read = async (method: 'HEAD' | 'GET') => {
    try {
      const response = await (config.fetch ?? fetch)(assetUrl, {
        method,
        headers: { Authorization: config.apiKey },
        signal: AbortSignal.timeout(config.timeoutMs ?? DEFAULT_TIMEOUT_MS),
      });
      await response.body?.cancel();
      return response.ok;
    } catch {
      return false;
    }
  };
  return (await read('HEAD')) || (await read('GET'));
}

/** Lists an uploaded file among the issue's attachments. */
async function attachFile(
  config: AuthedLinearConfig,
  issueId: string,
  file: FeedbackFile,
): Promise<{ ok: true } | { ok: false; detail: string }> {
  const created = await linearRequest(config, ATTACHMENT_CREATE_MUTATION, {
    input: { issueId, title: file.filename, url: file.assetUrl },
  });
  if (!created.ok) return { ok: false, detail: created.detail };
  const success = (
    created.data['attachmentCreate'] as { success?: boolean } | null
  )?.success;
  return success
    ? { ok: true }
    : { ok: false, detail: 'attachmentCreate did not report success' };
}

const altText = (filename: string) => filename.replace(/[[\]]/g, '\\$&');

/**
 * Attaches uploaded files to an issue that already exists and shows the images
 * inline below its description. Never throws and never files an issue: a file
 * that fails is reported as not attached. For a report that was already filed,
 * the files it already carries, by name, are not attached again.
 */
export async function attachFeedbackFiles(
  authed: AuthedLinearConfig,
  issue: {
    id: string;
    description: string;
    duplicate: boolean;
    files: readonly FeedbackFile[];
  },
): Promise<AttachFeedbackFilesResult> {
  const result: AttachFeedbackFilesResult = {
    attached: [],
    notAttached: [],
    notShownInline: [],
  };
  let description = issue.description;
  const existing = new Map<string, string>();
  if (issue.duplicate) {
    const found = await linearRequest(authed, ISSUE_FILES_QUERY, {
      id: issue.id,
    });
    const current = found.ok
      ? (found.data['issue'] as {
          description?: string | null;
          attachments?: { nodes?: { title: string; url: string }[] };
        } | null)
      : null;
    if (!current) {
      // Without the issue's current files, attaching could repeat them.
      console.error(
        `Linear feedback issue ${issue.id}: files were not attached: ${
          found.ok ? 'issue not found' : found.detail
        }`,
      );
      result.notAttached = issue.files.map((f) => f.filename);
      return result;
    }
    description = current.description ?? description;
    for (const { title, url } of current.attachments?.nodes ?? []) {
      existing.set(title, url);
    }
  }

  const inline: { filename: string; line: string }[] = [];
  for (const file of issue.files) {
    const url = existing.get(file.filename) ?? file.assetUrl;
    if (!existing.has(file.filename)) {
      const attached = await attachFile(authed, issue.id, file);
      if (!attached.ok) {
        console.error(
          `Linear feedback issue ${issue.id}: file ${JSON.stringify(file.filename)} was not attached: ${attached.detail}`,
        );
        result.notAttached.push(file.filename);
        continue;
      }
    }
    result.attached.push(file.filename);
    if (isFeedbackImage(file) && !description.includes(url)) {
      inline.push({
        filename: file.filename,
        line: `![${altText(file.filename)}](${url})`,
      });
    }
  }
  if (!inline.length) return result;

  const lines = inline.map((i) => i.line).join('\n\n');
  const updated = await linearRequest(authed, ISSUE_UPDATE_MUTATION, {
    id: issue.id,
    input: {
      description: description.includes(IMAGES_HEADING)
        ? `${description}\n\n${lines}`
        : `${description}\n\n${IMAGES_HEADING}\n\n${lines}`,
    },
  });
  const shown =
    updated.ok &&
    (updated.data['issueUpdate'] as { success?: boolean } | null)?.success;
  if (!shown) {
    console.error(
      `Linear feedback issue ${issue.id}: images were not shown inline: ${
        updated.ok ? 'issueUpdate did not report success' : updated.detail
      }`,
    );
    result.notShownInline = inline.map((i) => i.filename);
  }
  return result;
}
