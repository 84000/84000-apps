/**
 * The comparison MCP App: connects to the host, asks for fullscreen, waits
 * for the comparison set the agent sent, then mounts the view over the
 * app-only folio tool, sending decisions back as a message.
 */
import { App, type McpUiHostContext } from '@modelcontextprotocol/ext-apps';
import { Card, MutedText } from '@eightyfourthousand/design-system/core';
import { ComparisonView } from '@eightyfourthousand/lib-editing/comparison';
import { StrictMode, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { requestFullscreen } from './display-mode';
import { createComparisonOpening, type Opening } from './comparison-opening';
import { createMcpFolioSource } from './mcp-folio-source';
import { createMessageSender } from './send-message';

/** The view's height when the host sets no height of its own. */
const DEFAULT_HEIGHT = 640;

/** Fits the view to the host's container: its height, at most its maximum, or the window in fullscreen. */
const applyHostContext = (context: McpUiHostContext | undefined) => {
  const dimensions = context?.containerDimensions;
  const height =
    dimensions && 'height' in dimensions
      ? `${dimensions.height}px`
      : context?.displayMode === 'fullscreen'
        ? '100vh'
        : `${Math.min(
            (dimensions && 'maxHeight' in dimensions && dimensions.maxHeight) ||
              DEFAULT_HEIGHT,
            DEFAULT_HEIGHT,
          )}px`;
  document.documentElement.style.setProperty('--app-height', height);
};

const errorText = (error: unknown) =>
  error instanceof Error ? error.message : String(error);

const root = createRoot(document.getElementById('root') as HTMLElement);
const render = (node: ReactNode) =>
  root.render(<StrictMode>{node}</StrictMode>);
const status = (text: string) =>
  render(
    <MutedText role="status" className="p-4">
      {text}
    </MutedText>,
  );

const refused = (problems: string[]) =>
  render(
    <Card role="alert" className="m-4 flex flex-col gap-2 p-4 text-sm">
      <p className="font-semibold text-error">
        The comparison set was refused.
      </p>
      <ul className="list-disc ps-5">
        {problems.map((problem, index) => (
          <li key={index}>{problem}</li>
        ))}
      </ul>
    </Card>,
  );

async function main() {
  applyHostContext(undefined);
  status('Connecting…');

  const app = new App({ name: 'comparison', version: '0.1.0' });
  const opening = createComparisonOpening();
  app.ontoolinput = (params) => opening.toolInput(params.arguments);
  app.ontoolresult = (result) => opening.toolResult(result);
  app.onhostcontextchanged = (changed) => {
    if (changed.containerDimensions || changed.displayMode) {
      applyHostContext({ ...app.getHostContext(), ...changed });
    }
  };

  try {
    await app.connect();
  } catch (error) {
    status(`Could not connect to the host: ${errorText(error)}`);
    return;
  }
  applyHostContext(app.getHostContext());
  void requestFullscreen(app);

  status('Waiting for the comparison set…');
  const opened: Opening = await opening.resolve();
  switch (opened.status) {
    case 'refused':
      return refused(opened.problems);
    case 'missing':
      return status('No comparison set arrived from the host.');
    case 'ready':
      return render(
        <ComparisonView
          className="h-full"
          set={opened.set}
          folioSource={createMcpFolioSource(app)}
          onSend={createMessageSender(app)}
        />,
      );
  }
}

void main();
