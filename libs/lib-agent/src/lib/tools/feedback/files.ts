import { createHmac, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';

/** A file the caller uploaded to Linear, ready to attach. */
export interface FeedbackFile {
  filename: string;
  contentType: string;
  assetUrl: string;
}

/** Image types, which are also shown inline in the issue description. */
export const FEEDBACK_IMAGE_TYPES: readonly string[] = Object.freeze([
  'image/png',
  'image/jpeg',
  'image/gif',
  'image/webp',
]);

export const FEEDBACK_FILE_TYPES: readonly string[] = Object.freeze([
  ...FEEDBACK_IMAGE_TYPES,
  'application/pdf',
  'text/plain',
  'text/markdown',
  'text/csv',
  'application/json',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
]);

export const MAX_FEEDBACK_FILES = 5;

export const MAX_FEEDBACK_FILE_BYTES = 10 * 1024 * 1024;

/** How long an upload id may be used to file a report. */
const UPLOAD_ID_TTL_MS = 24 * 60 * 60 * 1000;

export const feedbackFilesField = z
  .array(z.string().min(1).max(4000))
  .optional()
  .describe(
    `Upload ids of files the user agreed to attach, from prepare-feedback-upload, after each file was PUT to its URL. At most ${MAX_FEEDBACK_FILES}.`,
  );

export const isFeedbackImage = (file: { contentType: string }) =>
  FEEDBACK_IMAGE_TYPES.includes(file.contentType);

/** The media type without parameters, lower-cased. */
export const mediaType = (contentType: string) =>
  contentType.split(';')[0].trim().toLowerCase();

/**
 * Checks a requested upload against the type allow-list and the size limit.
 * Returns a message naming the file when it is refused.
 */
export function uploadRequestProblem(file: {
  filename: string;
  contentType: string;
  size: number;
}): string | undefined {
  if (!FEEDBACK_FILE_TYPES.includes(mediaType(file.contentType))) {
    return `"${file.filename}" has content type "${file.contentType}", which cannot be attached. Allowed types: ${FEEDBACK_FILE_TYPES.join(', ')}. No upload URL was issued.`;
  }
  if (file.size > MAX_FEEDBACK_FILE_BYTES) {
    return `"${file.filename}" is too large: each file may be at most 10 MB. No upload URL was issued.`;
  }
  return undefined;
}

type UploadClaims = FeedbackFile & { userId: string; expiresAt: number };

const hmac = (secret: string, payload: string) =>
  createHmac('sha256', `feedback-upload:${secret}`)
    .update(payload)
    .digest('base64url');

/**
 * Signs an upload id that ties the uploaded asset to the caller, so filing
 * needs no storage. `secret` is the server's Linear key, never returned.
 */
export function signUploadId(
  secret: string,
  claims: Omit<UploadClaims, 'expiresAt'>,
  now = Date.now(),
): string {
  const payload = Buffer.from(
    JSON.stringify({ ...claims, expiresAt: now + UPLOAD_ID_TTL_MS }),
  ).toString('base64url');
  return `${payload}.${hmac(secret, payload)}`;
}

/**
 * Reads an upload id issued to `userId`. Undefined when it is malformed,
 * forged, expired or another user's.
 */
export function verifyUploadId(
  secret: string,
  uploadId: string,
  userId: string,
  now = Date.now(),
): FeedbackFile | undefined {
  const [payload, signature, extra] = uploadId.split('.');
  if (!payload || !signature || extra !== undefined) return undefined;
  const expected = Buffer.from(hmac(secret, payload));
  const given = Buffer.from(signature);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) {
    return undefined;
  }
  let claims: Partial<UploadClaims>;
  try {
    claims = JSON.parse(Buffer.from(payload, 'base64url').toString());
  } catch {
    return undefined;
  }
  const { filename, contentType, assetUrl } = claims;
  if (
    !userId ||
    claims.userId !== userId ||
    typeof claims.expiresAt !== 'number' ||
    claims.expiresAt < now ||
    typeof filename !== 'string' ||
    typeof contentType !== 'string' ||
    typeof assetUrl !== 'string'
  ) {
    return undefined;
  }
  return { filename, contentType, assetUrl };
}
