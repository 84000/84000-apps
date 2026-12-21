/**
 * @jest-environment node
 */
import { NextRequest } from 'next/server';

const mockGetUser = jest.fn();
const mockCheckPermission = jest.fn();
const mockGetInvalidLinks = jest.fn();
const mockGetPendingLinksToPublished = jest.fn();

/** The request's cookie-session client: the signed-in editor, never anon. */
const mockSessionClient = { auth: { getUser: mockGetUser } };

jest.mock('../client-ssr', () => ({
  createServerClient: async () => mockSessionClient,
}));
jest.mock('../auth', () => ({
  checkPermission: (...args: unknown[]) => mockCheckPermission(...args),
}));
jest.mock('./invalid-links', () => ({
  getInvalidLinks: (...args: unknown[]) => mockGetInvalidLinks(...args),
}));
jest.mock('./pending-published', () => ({
  ...jest.requireActual('./pending-published'),
  getPendingLinksToPublished: (...args: unknown[]) =>
    mockGetPendingLinksToPublished(...args),
}));

const request = (query = '') =>
  new NextRequest(`http://localhost/api/mentions/invalid-links${query}`);

/** A fresh copy of the module, so each test starts with an empty cache. */
const handlers = () => {
  let module: typeof import('./handlers') | undefined;
  jest.isolateModules(() => {
    module = jest.requireActual('./handlers');
  });
  return module as typeof import('./handlers');
};

beforeEach(() => {
  jest.clearAllMocks();
  jest.useRealTimers();
  mockGetUser.mockResolvedValue({ data: { user: { id: 'u1' } } });
  mockCheckPermission.mockResolvedValue(true);
  mockGetInvalidLinks.mockResolvedValue({ links: [], checked: 3 });
});

describe('handleInvalidLinksGet', () => {
  it('refuses a signed-out caller and one without editor access', async () => {
    const { handleInvalidLinksGet } = handlers();

    mockGetUser.mockResolvedValueOnce({ data: { user: null } });
    expect((await handleInvalidLinksGet(request())).status).toBe(401);

    mockCheckPermission.mockResolvedValueOnce(false);
    expect((await handleInvalidLinksGet(request())).status).toBe(403);
    expect(mockGetInvalidLinks).not.toHaveBeenCalled();
  });

  it('checks access on a cache hit, and serves nothing without it', async () => {
    const { handleInvalidLinksGet } = handlers();
    mockGetInvalidLinks.mockResolvedValueOnce({
      links: [{ annotationUuid: 'a1' }],
      checked: 1,
    });
    expect((await handleInvalidLinksGet(request())).status).toBe(200);

    mockGetUser.mockResolvedValueOnce({ data: { user: null } });
    const signedOut = await handleInvalidLinksGet(request());
    expect(signedOut.status).toBe(401);
    expect(await signedOut.json()).not.toHaveProperty('links');

    mockCheckPermission.mockResolvedValueOnce(false);
    const noAccess = await handleInvalidLinksGet(request());
    expect(noAccess.status).toBe(403);
    expect(await noAccess.json()).not.toHaveProperty('links');

    // the first request and the 403; a signed-out caller stops before it
    expect(mockCheckPermission).toHaveBeenCalledTimes(2);
    expect(mockCheckPermission).toHaveBeenLastCalledWith({
      client: mockSessionClient,
      permission: 'editor.read',
    });
    expect(mockGetInvalidLinks).toHaveBeenCalledTimes(1);
  });

  it('runs the check with the signed-in session client', async () => {
    const { handleInvalidLinksGet } = handlers();
    await handleInvalidLinksGet(request());
    expect(mockGetInvalidLinks).toHaveBeenCalledWith({
      client: mockSessionClient,
    });
  });

  it('serves the cached check for an hour, and reruns it on refresh', async () => {
    jest.useFakeTimers({ now: 0 });
    const { handleInvalidLinksGet, INVALID_LINKS_TTL_MS } = handlers();

    const first = await (await handleInvalidLinksGet(request())).json();
    await handleInvalidLinksGet(request());
    expect(mockGetInvalidLinks).toHaveBeenCalledTimes(1);
    expect(first).toEqual({
      links: [],
      checked: 3,
      checkedAt: new Date(0).toISOString(),
    });

    await handleInvalidLinksGet(request('?refresh=1'));
    expect(mockGetInvalidLinks).toHaveBeenCalledTimes(2);

    jest.setSystemTime(INVALID_LINKS_TTL_MS + 1);
    await handleInvalidLinksGet(request());
    expect(mockGetInvalidLinks).toHaveBeenCalledTimes(3);
  });

  it('shares one check between callers that arrive while it runs', async () => {
    const { handleInvalidLinksGet } = handlers();
    let finish: (value: unknown) => void = () => undefined;
    mockGetInvalidLinks.mockReturnValueOnce(
      new Promise((resolve) => (finish = resolve)),
    );

    const a = handleInvalidLinksGet(request());
    const b = handleInvalidLinksGet(request('?refresh=1'));
    await new Promise((resolve) => setTimeout(resolve, 0));
    finish({ links: [], checked: 1 });

    expect((await a).status).toBe(200);
    expect((await b).status).toBe(200);
    expect(mockGetInvalidLinks).toHaveBeenCalledTimes(1);
  });

  it('does not cache a failed check', async () => {
    const { handleInvalidLinksGet } = handlers();
    mockGetInvalidLinks.mockResolvedValueOnce(null);

    expect((await handleInvalidLinksGet(request())).status).toBe(500);
    expect((await handleInvalidLinksGet(request())).status).toBe(200);
    expect(mockGetInvalidLinks).toHaveBeenCalledTimes(2);
  });
});

describe('handleTargetPublishedGet', () => {
  it('counts each source work’s comments once', async () => {
    const { handleTargetPublishedGet } = handlers();
    mockGetPendingLinksToPublished.mockResolvedValue([
      { commentUuid: 'c1', source: { uuid: 'w1' } },
      { commentUuid: 'c1', source: { uuid: 'w1' } },
      { commentUuid: 'c2', source: { uuid: 'w1' } },
      { commentUuid: 'c3', source: { uuid: 'w2' } },
      { commentUuid: 'c4', source: null },
    ]);

    const response = await handleTargetPublishedGet();

    expect(await response.json()).toEqual({ counts: { w1: 2, w2: 1 } });
    expect(mockGetPendingLinksToPublished).toHaveBeenCalledWith({
      client: mockSessionClient,
    });
  });

  it('refuses a signed-out caller and one without editor access', async () => {
    const { handleTargetPublishedGet } = handlers();

    mockGetUser.mockResolvedValueOnce({ data: { user: null } });
    expect((await handleTargetPublishedGet()).status).toBe(401);

    mockCheckPermission.mockResolvedValueOnce(false);
    expect((await handleTargetPublishedGet()).status).toBe(403);
    expect(mockGetPendingLinksToPublished).not.toHaveBeenCalled();
  });
});
