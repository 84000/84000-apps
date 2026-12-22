import type { GraphQLContext } from '../../context';

const mockHasPermission = jest.fn();
const mockGetInvalidLinks = jest.fn();
const mockGetPendingLinksToPublished = jest.fn();

jest.mock('@eightyfourthousand/data-access', () => ({
  ...jest.requireActual('@eightyfourthousand/data-access'),
  hasPermission: (args: unknown) => mockHasPermission(args),
  getInvalidLinks: (args: unknown) => mockGetInvalidLinks(args),
  getPendingLinksToPublished: (args: unknown) =>
    mockGetPendingLinksToPublished(args),
}));

/** The request's own client: the signed-in caller, never anon. */
const sessionClient = { caller: 'signed-in' };

const ctx = ({
  signedIn = true,
  source = 'draft',
}: { signedIn?: boolean; source?: 'draft' | 'published' } = {}) =>
  ({
    supabase: sessionClient,
    source,
    session: signedIn ? { userId: 'u1', email: '', claims: {} } : null,
  }) as unknown as GraphQLContext;

/** A fresh copy of the module, so each test starts with an empty cache. */
const resolvers = () => {
  let loaded: typeof import('./mention-links.resolver') | undefined;
  jest.isolateModules(() => {
    loaded = jest.requireActual('./mention-links.resolver');
  });
  return loaded as typeof import('./mention-links.resolver');
};

beforeEach(() => {
  jest.clearAllMocks();
  jest.useRealTimers();
  mockHasPermission.mockResolvedValue(true);
  mockGetInvalidLinks.mockResolvedValue({ links: [], checked: 3 });
});

describe('invalidLinks', () => {
  it('refuses a signed-out caller and one without editor.read', async () => {
    const { invalidLinksQueryResolver } = resolvers();

    await expect(
      invalidLinksQueryResolver(null, {}, ctx({ signedIn: false })),
    ).rejects.toThrow('Not authenticated');

    mockHasPermission.mockResolvedValueOnce(false);
    await expect(invalidLinksQueryResolver(null, {}, ctx())).rejects.toThrow(
      'editor.read',
    );
    expect(mockGetInvalidLinks).not.toHaveBeenCalled();
  });

  it('checks access on a cache hit, and serves nothing without it', async () => {
    const { invalidLinksQueryResolver } = resolvers();
    mockGetInvalidLinks.mockResolvedValueOnce({
      links: [{ annotationUuid: 'a1' }],
      checked: 1,
    });
    await invalidLinksQueryResolver(null, {}, ctx());

    await expect(
      invalidLinksQueryResolver(null, {}, ctx({ signedIn: false })),
    ).rejects.toThrow('Not authenticated');
    mockHasPermission.mockResolvedValueOnce(false);
    await expect(invalidLinksQueryResolver(null, {}, ctx())).rejects.toThrow(
      'editor.read',
    );

    // the first request and the refusal; a signed-out caller stops before it
    expect(mockHasPermission).toHaveBeenCalledTimes(2);
    expect(mockHasPermission).toHaveBeenLastCalledWith({
      client: sessionClient,
      permission: 'editor.read',
    });
    expect(mockGetInvalidLinks).toHaveBeenCalledTimes(1);
  });

  it('runs the check with the caller’s own client', async () => {
    const { invalidLinksQueryResolver } = resolvers();
    await invalidLinksQueryResolver(null, {}, ctx());
    expect(mockGetInvalidLinks).toHaveBeenCalledWith({ client: sessionClient });
  });

  it('serves the cached check for an hour, and reruns it on refresh', async () => {
    jest.useFakeTimers({ now: 0 });
    const { invalidLinksQueryResolver, INVALID_LINKS_TTL_MS } = resolvers();

    const first = await invalidLinksQueryResolver(null, {}, ctx());
    await invalidLinksQueryResolver(null, { refresh: false }, ctx());
    expect(mockGetInvalidLinks).toHaveBeenCalledTimes(1);
    expect(first).toEqual({
      links: [],
      checked: 3,
      checkedAt: new Date(0).toISOString(),
    });

    await invalidLinksQueryResolver(null, { refresh: true }, ctx());
    expect(mockGetInvalidLinks).toHaveBeenCalledTimes(2);

    jest.setSystemTime(INVALID_LINKS_TTL_MS + 1);
    await invalidLinksQueryResolver(null, {}, ctx());
    expect(mockGetInvalidLinks).toHaveBeenCalledTimes(3);
  });

  it('shares one check between callers that arrive while it runs', async () => {
    const { invalidLinksQueryResolver } = resolvers();
    let finish: (value: unknown) => void = () => undefined;
    mockGetInvalidLinks.mockReturnValueOnce(
      new Promise((resolve) => (finish = resolve)),
    );

    const a = invalidLinksQueryResolver(null, {}, ctx());
    const b = invalidLinksQueryResolver(null, { refresh: true }, ctx());
    await new Promise((resolve) => setTimeout(resolve, 0));
    finish({ links: [], checked: 1 });

    expect((await a).checked).toBe(1);
    expect((await b).checked).toBe(1);
    expect(mockGetInvalidLinks).toHaveBeenCalledTimes(1);
  });

  it('does not cache a failed check', async () => {
    const { invalidLinksQueryResolver } = resolvers();
    mockGetInvalidLinks.mockResolvedValueOnce(null);

    await expect(invalidLinksQueryResolver(null, {}, ctx())).rejects.toThrow(
      'Could not check links.',
    );
    expect((await invalidLinksQueryResolver(null, {}, ctx())).checked).toBe(3);
    expect(mockGetInvalidLinks).toHaveBeenCalledTimes(2);
  });

  it('reads nothing for a published content source', async () => {
    const { invalidLinksQueryResolver } = resolvers();
    const report = await invalidLinksQueryResolver(
      null,
      {},
      ctx({ source: 'published' }),
    );
    expect(report.links).toEqual([]);
    expect(mockHasPermission).toHaveBeenCalledTimes(1);
    expect(mockGetInvalidLinks).not.toHaveBeenCalled();
  });
});

describe('targetPublishedCounts', () => {
  it('counts each source work’s comments once, with the caller’s client', async () => {
    const { targetPublishedCountsQueryResolver } = resolvers();
    mockGetPendingLinksToPublished.mockResolvedValue([
      { commentUuid: 'c1', source: { uuid: 'w1' } },
      { commentUuid: 'c1', source: { uuid: 'w1' } },
      { commentUuid: 'c2', source: { uuid: 'w1' } },
      { commentUuid: 'c3', source: { uuid: 'w2' } },
      { commentUuid: 'c4', source: null },
    ]);

    expect(await targetPublishedCountsQueryResolver(null, {}, ctx())).toEqual([
      { workUuid: 'w1', count: 2 },
      { workUuid: 'w2', count: 1 },
    ]);
    expect(mockGetPendingLinksToPublished).toHaveBeenCalledWith({
      client: sessionClient,
    });
  });

  it('refuses a signed-out caller and one without editor.read', async () => {
    const { targetPublishedCountsQueryResolver } = resolvers();

    await expect(
      targetPublishedCountsQueryResolver(null, {}, ctx({ signedIn: false })),
    ).rejects.toThrow('Not authenticated');
    mockHasPermission.mockResolvedValueOnce(false);
    await expect(
      targetPublishedCountsQueryResolver(null, {}, ctx()),
    ).rejects.toThrow('editor.read');
    expect(mockGetPendingLinksToPublished).not.toHaveBeenCalled();
  });

  it('reads nothing for a published content source', async () => {
    const { targetPublishedCountsQueryResolver } = resolvers();
    expect(
      await targetPublishedCountsQueryResolver(
        null,
        {},
        ctx({ source: 'published' }),
      ),
    ).toEqual([]);
    expect(mockGetPendingLinksToPublished).not.toHaveBeenCalled();
  });
});
