import { requestFullscreen } from './display-mode';

const app = (
  availableDisplayModes: string[] | undefined,
  requestDisplayMode: jest.Mock,
) => ({
  getHostContext: () => ({ availableDisplayModes }),
  requestDisplayMode,
});

describe('requestFullscreen', () => {
  it('asks for fullscreen and reports a grant', async () => {
    const request = jest.fn().mockResolvedValue({ mode: 'fullscreen' });

    await expect(
      requestFullscreen(app(['inline', 'fullscreen'], request)),
    ).resolves.toBe(true);
    expect(request).toHaveBeenCalledWith({ mode: 'fullscreen' });
  });

  it('asks a host that lists no display modes', async () => {
    const request = jest.fn().mockResolvedValue({ mode: 'inline' });

    await expect(requestFullscreen(app(undefined, request))).resolves.toBe(
      false,
    );
    expect(request).toHaveBeenCalled();
  });

  it('asks a host that lists an empty set of display modes', async () => {
    const request = jest.fn().mockResolvedValue({ mode: 'fullscreen' });

    await expect(requestFullscreen(app([], request))).resolves.toBe(true);
  });

  it('does not ask a host that lists modes without fullscreen', async () => {
    const request = jest.fn();

    await expect(requestFullscreen(app(['inline'], request))).resolves.toBe(
      false,
    );
    expect(request).not.toHaveBeenCalled();
  });

  it('stays inline when the host refuses', async () => {
    const request = jest.fn().mockRejectedValue(new Error('no'));

    await expect(requestFullscreen(app(['fullscreen'], request))).resolves.toBe(
      false,
    );
  });
});
