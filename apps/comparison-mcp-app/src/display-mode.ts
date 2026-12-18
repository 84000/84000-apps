/** The part of the ext-apps `App` that asks the host for a display mode. */
export interface DisplayModeApp {
  getHostContext(): { availableDisplayModes?: string[] } | undefined;
  requestDisplayMode(params: { mode: 'fullscreen' }): Promise<{ mode: string }>;
}

/**
 * Asks the host for fullscreen unless it lists display modes, none of them
 * fullscreen.
 * Resolves `true` when the host granted it; a refusal or a host without
 * fullscreen leaves the view inline at the size it was given.
 */
export async function requestFullscreen(app: DisplayModeApp): Promise<boolean> {
  const modes = app.getHostContext()?.availableDisplayModes;
  if (modes?.length && !modes.includes('fullscreen')) return false;
  try {
    const { mode } = await app.requestDisplayMode({ mode: 'fullscreen' });
    return mode === 'fullscreen';
  } catch {
    return false;
  }
}
