import { act, cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Dialog } from '@eightyfourthousand/design-system';

import { RenumberDialog } from './RenumberDialog';
import type { StackController } from './StackController';

// See PassageStackController.spec.ts.
jest.mock('next/server', () => ({
  NextRequest: class {},
  NextResponse: class {},
}));
jest.mock('resend', () => ({ Resend: class {} }));

afterEach(cleanup);

const setup = ({
  pairs = [],
  loaded = true,
}: {
  pairs?: [string, string][];
  loaded?: boolean;
}) => {
  const renumberFrom = jest.fn();
  const close = jest.fn();
  const loadSeries = jest.fn().mockResolvedValue(loaded);
  let changed: () => void = () => undefined;
  const controller = {
    loadSeries,
    work: {
      spine: {
        observe: (listener: () => void) => {
          changed = listener;
          return () => undefined;
        },
      },
      renumberFrom,
      renumberingFrom: () => ({
        changes: pairs.map(([from, to], i) => ({ uuid: `p${i}`, from, to })),
      }),
    },
  } as unknown as StackController;
  render(
    <Dialog open>
      <RenumberDialog
        controller={controller}
        uuid="p0"
        label="1.14"
        close={close}
      />
    </Dialog>,
  );
  return { renumberFrom, close, loadSeries, change: () => changed() };
};

describe('RenumberDialog', () => {
  it.each<[string, [string, string][]]>([
    ['1.14 becomes 1.13 (1 passage).', [['1.14', '1.13']]],
    [
      '1.14–1.15 become 1.13–1.14 (3 passages).',
      [
        ['1.14', '1.13'],
        ['1.15', '1.14'],
        ['1.15.1', '1.14.1'],
      ],
    ],
  ])('says "%s" and renumbers once confirmed', async (text, pairs) => {
    const { renumberFrom, close } = setup({ pairs });
    expect(await screen.findByText(text)).toBeTruthy();
    expect(renumberFrom).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Renumber' }));
    expect(renumberFrom).toHaveBeenCalledWith('p0');
    expect(close).toHaveBeenCalled();
  });

  it('changes nothing when cancelled', async () => {
    const { renumberFrom, close } = setup({ pairs: [['1.14', '1.13']] });
    await screen.findByRole('button', { name: 'Renumber' });
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(close).toHaveBeenCalled();
    expect(renumberFrom).not.toHaveBeenCalled();
  });

  // The page's own undo works while the dialog is open.
  it('reads the series again when the passages change behind it', async () => {
    const pairs: [string, string][] = [['1.14', '1.13']];
    const { loadSeries, change } = setup({ pairs });
    await screen.findByText('1.14 becomes 1.13 (1 passage).');
    pairs.push(['1.15', '1.14']);
    act(change);
    expect(screen.queryByRole('button', { name: 'Renumber' })).toBeNull();
    await screen.findByText('1.14–1.15 become 1.13–1.14 (2 passages).');
    expect(loadSeries).toHaveBeenCalledTimes(2);
  });

  it.each([
    ['already in order', { pairs: [] }],
    ['could not all be read', { loaded: false }],
  ])('offers nothing to confirm when %s', async (text, options) => {
    setup(options as Parameters<typeof setup>[0]);
    expect(await screen.findByText(new RegExp(text))).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Renumber' })).toBeNull();
  });
});
