import { act, fireEvent, render } from '@testing-library/react';

import { StackPrint } from './StackPrint';

jest.mock('@eightyfourthousand/client-graphql', () => ({
  createGraphQLClient: () => ({}),
  getWorkGlossaryTerms: jest.fn(),
}));
const navigation = { uuid: 'work-1', toh: 'toh8', focusMode: false };
jest.mock('../shared/NavigationContext', () => ({
  useNavigation: () => navigation,
}));
jest.mock('../shared/glossary/GlossaryInstanceBody', () => ({
  GlossaryInstanceBody: () => null,
}));
jest.mock('./stack-work-context', () => ({ useStackWork: jest.fn() }));
jest.mock('./stack-print', () => ({ readStackForPrint: jest.fn() }));

const { getWorkGlossaryTerms } = jest.requireMock(
  '@eightyfourthousand/client-graphql',
) as { getWorkGlossaryTerms: jest.Mock };
const { useStackWork } = jest.requireMock('./stack-work-context') as {
  useStackWork: jest.Mock;
};
const { readStackForPrint } = jest.requireMock('./stack-print') as {
  readStackForPrint: jest.Mock;
};

const translation = {
  getTab: () => 'translation',
  setActiveToh: jest.fn(),
  hasEarlierPassages: () => false,
  rowStyle: () => ({}),
  rows: [
    {
      meta: { uuid: 'blank', label: '', type: 'translation' },
      html: '<p><a class="mention-link" entity-type="folio">[F.1.a]</a></p>',
      blank: true,
    },
    {
      meta: { uuid: 'text', label: '1.1', type: 'translation' },
      html: '<p>Homage</p>',
      blank: false,
    },
  ],
};

/** Prints, and returns the print document as it was when printed. */
const printDocument = async () => {
  let printed: HTMLElement | null = null;
  const print = jest.spyOn(window, 'print').mockImplementation(() => {
    printed = document
      .querySelector<HTMLElement>('[data-stack-print]')
      ?.cloneNode(true) as HTMLElement;
  });
  render(
    <StackPrint>
      <span>reader</span>
    </StackPrint>,
  );
  await act(async () => {
    fireEvent.keyDown(window, { key: 'p', metaKey: true });
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  print.mockRestore();
  return printed as HTMLElement | null;
};

beforeEach(() => {
  useStackWork.mockReturnValue({
    readOnly: true,
    controllerFor: (tab: string) =>
      tab === 'translation' ? translation : null,
  });
  readStackForPrint.mockImplementation(async (controller) => controller.rows);
  getWorkGlossaryTerms.mockResolvedValue({
    terms: [],
    hasMoreAfter: false,
    hasMoreBefore: false,
    totalCount: 0,
  });
});

afterEach(() => {
  act(() => {
    window.dispatchEvent(new Event('afterprint'));
  });
  jest.clearAllMocks();
});

describe('StackPrint blank passages', () => {
  it('marks the blank passages it prints', async () => {
    const printed = await printDocument();

    expect(
      printed?.querySelector('#blank')?.hasAttribute('data-blank-passage'),
    ).toBe(true);
    expect(
      printed?.querySelector('#text')?.hasAttribute('data-blank-passage'),
    ).toBe(false);
  });

  it('prints in focus mode when the reader is in it', async () => {
    navigation.focusMode = false;
    expect((await printDocument())?.classList.contains('focus-mode')).toBe(
      false,
    );
    act(() => {
      window.dispatchEvent(new Event('afterprint'));
    });

    navigation.focusMode = true;
    expect((await printDocument())?.classList.contains('focus-mode')).toBe(
      true,
    );
    navigation.focusMode = false;
  });
});
