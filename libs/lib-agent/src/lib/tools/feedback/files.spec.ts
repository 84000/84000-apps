/**
 * @jest-environment node
 */
import {
  FEEDBACK_FILE_TYPES,
  MAX_FEEDBACK_FILE_BYTES,
  feedbackFilesField,
  signUploadId,
  uploadRequestProblem,
  verifyUploadId,
} from './files';

const request = (
  over: Partial<{ contentType: string; size: number }> = {},
) => ({
  filename: 'error.png',
  contentType: 'image/png',
  size: 1024,
  ...over,
});

describe('uploadRequestProblem', () => {
  it('accepts every allowed type', () => {
    for (const contentType of FEEDBACK_FILE_TYPES) {
      expect(uploadRequestProblem(request({ contentType }))).toBeUndefined();
    }
  });

  it('accepts docx and xlsx, and a type with parameters or capitals', () => {
    expect(
      uploadRequestProblem(
        request({
          contentType:
            'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        }),
      ),
    ).toBeUndefined();
    expect(
      uploadRequestProblem(
        request({
          contentType:
            'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        }),
      ),
    ).toBeUndefined();
    expect(
      uploadRequestProblem(
        request({ contentType: 'Text/Plain; charset=utf-8' }),
      ),
    ).toBeUndefined();
  });

  it('refuses a disallowed type, naming the file and the allowed types', () => {
    const message = uploadRequestProblem(
      request({ contentType: 'application/zip' }),
    );

    expect(message).toContain('"error.png"');
    expect(message).toContain('application/zip');
    for (const type of FEEDBACK_FILE_TYPES) expect(message).toContain(type);
    expect(message).toContain('No upload URL was issued');
  });

  it('accepts a file at 10 MB and refuses one over it, naming it and the limit', () => {
    expect(
      uploadRequestProblem(request({ size: MAX_FEEDBACK_FILE_BYTES })),
    ).toBeUndefined();

    const message = uploadRequestProblem(
      request({ size: MAX_FEEDBACK_FILE_BYTES + 1 }),
    );
    expect(message).toContain('"error.png"');
    expect(message).toContain('10 MB');
  });
});

describe('upload ids', () => {
  const claims = {
    userId: 'user-a',
    filename: 'error.png',
    contentType: 'image/png',
    assetUrl: 'https://uploads.linear.test/a/b',
  };
  const file = {
    filename: claims.filename,
    contentType: claims.contentType,
    assetUrl: claims.assetUrl,
  };

  it('round-trips for the user it was issued to', () => {
    const id = signUploadId('secret', claims);

    expect(verifyUploadId('secret', id, 'user-a')).toEqual(file);
  });

  it('does not carry the secret', () => {
    const id = signUploadId('the-linear-key', claims);

    expect(id).not.toContain('the-linear-key');
    expect(Buffer.from(id.split('.')[0], 'base64url').toString()).not.toContain(
      'the-linear-key',
    );
  });

  it("refuses another user's id", () => {
    const id = signUploadId('secret', claims);

    expect(verifyUploadId('secret', id, 'user-b')).toBeUndefined();
  });

  it('refuses an id signed with another key', () => {
    const id = signUploadId('other', claims);

    expect(verifyUploadId('secret', id, 'user-a')).toBeUndefined();
  });

  it('refuses a tampered payload', () => {
    const [, signature] = signUploadId('secret', claims).split('.');
    const forged = Buffer.from(
      JSON.stringify({ ...claims, expiresAt: Date.now() + 1000 }),
    ).toString('base64url');

    expect(
      verifyUploadId('secret', `${forged}.${signature}`, 'user-a'),
    ).toBeUndefined();
  });

  it('refuses an expired id', () => {
    const issued = Date.now();
    const id = signUploadId('secret', claims, issued);
    const day = 24 * 60 * 60 * 1000;

    expect(verifyUploadId('secret', id, 'user-a', issued + day - 1)).toEqual(
      file,
    );
    expect(
      verifyUploadId('secret', id, 'user-a', issued + day + 1),
    ).toBeUndefined();
  });

  it('refuses a signature of the right length with multi-byte characters', () => {
    const [payload, signature] = signUploadId('secret', claims).split('.');
    const forged = `é${signature.slice(1)}`;

    expect(forged).toHaveLength(signature.length);
    expect(
      verifyUploadId('secret', `${payload}.${forged}`, 'user-a'),
    ).toBeUndefined();
  });

  it.each(['', 'abc', 'a.b.c', '.', 'not json.sig'])(
    'refuses a malformed id %j',
    (id) => {
      expect(verifyUploadId('secret', id, 'user-a')).toBeUndefined();
    },
  );
});

describe('feedbackFilesField', () => {
  it('is optional and takes a list of ids', () => {
    expect(feedbackFilesField.safeParse(undefined).success).toBe(true);
    expect(feedbackFilesField.safeParse(['a.b']).success).toBe(true);
    expect(feedbackFilesField.safeParse(['']).success).toBe(false);
  });
});
