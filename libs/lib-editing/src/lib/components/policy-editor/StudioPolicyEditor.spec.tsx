import * as dataAccess from '@eightyfourthousand/data-access';
import { act, fireEvent, render, screen } from '@testing-library/react';
import type { PolicyEditorProps } from './PolicyEditor';
import { StudioPolicyEditor } from './StudioPolicyEditor';

let editorProps: PolicyEditorProps | undefined;

jest.mock('@eightyfourthousand/data-access', () => ({
  checkPermission: jest.fn(),
  createBrowserClient: jest.fn(),
}));

// The editor has its own spec; this records what it was given.
jest.mock('./PolicyEditor', () => ({
  PolicyEditor: (props: PolicyEditorProps) => {
    editorProps = props;
    return <div data-testid="editor" />;
  },
}));

const mocked = dataAccess as jest.Mocked<typeof dataAccess>;
const client = {} as dataAccess.DataClient;

const grant = (...held: string[]) =>
  mocked.checkPermission.mockImplementation(async ({ permission }) =>
    held.includes(permission),
  );

describe('StudioPolicyEditor', () => {
  beforeEach(() => {
    jest.resetAllMocks();
    editorProps = undefined;
  });

  it.each([
    [['harness.read'], 'Read-only', { read: true, edit: false, admin: false }],
    [
      ['harness.read', 'harness.edit'],
      'Can edit',
      { read: true, edit: true, admin: false },
    ],
    [
      ['harness.read', 'harness.edit', 'harness.admin'],
      'Admin',
      { read: true, edit: true, admin: true },
    ],
    [[], 'No access', { read: false, edit: false, admin: false }],
  ])('with %j shows %s', async (held, label, permissions) => {
    grant(...held);
    render(<StudioPolicyEditor client={client} />);
    expect(await screen.findByText(label)).toBeTruthy();
    expect(editorProps?.permissions).toEqual(permissions);
    expect(mocked.checkPermission).toHaveBeenCalledWith({
      client,
      permission: 'harness.read',
    });
  });

  it('shows no editor until the check answers, and offers a retry when it fails', async () => {
    mocked.checkPermission.mockResolvedValue(null);
    render(<StudioPolicyEditor client={client} />);
    expect(screen.getByRole('status').textContent).toContain('Checking');
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.queryByTestId('editor')).toBeNull();

    grant('harness.read');
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    });
    expect(await screen.findByText('Read-only')).toBeTruthy();
    expect(screen.getByTestId('editor')).toBeTruthy();
  });

  it('asks before the page is left with unsaved changes', async () => {
    grant('harness.read', 'harness.edit');
    render(<StudioPolicyEditor client={client} />);
    await screen.findByText('Can edit');

    const leave = () => {
      const event = new Event('beforeunload', { cancelable: true });
      window.dispatchEvent(event);
      return event.defaultPrevented;
    };
    expect(leave()).toBe(false);
    act(() => editorProps?.onDirtyChange?.(true));
    expect(leave()).toBe(true);
    act(() => editorProps?.onDirtyChange?.(false));
    expect(leave()).toBe(false);
  });
});
