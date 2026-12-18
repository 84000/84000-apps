import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Editor, Mark, Node } from '@tiptap/core';
import type { ReactNode } from 'react';
import { BibliographyBubbleMenu } from './BibliographyBubbleMenu';
import { MainBubbleMenu } from './MainBubbleMenu';
import { TranslationBubbleMenu } from './TranslationBubbleMenu';

jest.mock('@tiptap/react/menus', () => ({
  BubbleMenu: ({ children }: { children: ReactNode }) => (
    <div data-testid="bubble-menu">{children}</div>
  ),
}));

jest.mock('@eightyfourthousand/client-graphql', () => ({
  createGraphQLClient: () => ({}),
  createComment: jest.fn(),
  searchEndnotes: jest.fn(async () => []),
  searchEntities: jest.fn(async () => []),
  searchWorkGlossaryTerms: jest.fn(async () => []),
}));

jest.mock('@eightyfourthousand/data-access', () => ({
  ...jest.requireActual('@eightyfourthousand/data-access'),
  createBrowserClient: () => ({}),
}));

jest.mock('../../shared', () => ({
  useNavigation: () => ({
    uuid: 'work-1',
    toh: 'toh1',
    editable: true,
    setFocusedComment: jest.fn(),
    updatePanel: jest.fn(),
    refreshComments: jest.fn(),
  }),
}));

const Document = Node.create({
  name: 'doc',
  topNode: true,
  content: 'paragraph+',
});

const Paragraph = Node.create({
  name: 'paragraph',
  group: 'block',
  content: 'inline*',
  addAttributes: () => ({
    textAlign: { default: null },
    wordBreak: { default: null },
    indent: { default: null },
    leadingSpace: { default: null },
  }),
  renderHTML: () => ['p', 0],
});

const Text = Node.create({ name: 'text', group: 'inline' });

const LinkMark = Mark.create({
  name: 'link',
  addAttributes: () => ({ href: { default: null } }),
  renderHTML: ({ HTMLAttributes }) => ['a', HTMLAttributes, 0],
});

const editors: Editor[] = [];

const createSelectedEditor = (content = '<p>selected translation text</p>') => {
  const editor = new Editor({
    element: document.createElement('div'),
    extensions: [Document, Paragraph, Text, LinkMark],
    content,
  });
  editor.commands.setTextSelection({ from: 2, to: 10 });
  editors.push(editor);
  return editor;
};

/** Returns every rendered button that has no visible text label. */
const getIconOnlyButtons = (root: HTMLElement): HTMLButtonElement[] =>
  Array.from(root.querySelectorAll<HTMLButtonElement>('button')).filter(
    (button) => button.textContent?.trim() === '',
  );

const EXPECTED_TRANSLATION_LABELS = [
  'Text alignment',
  'Word break',
  'Leading space',
  'Indent',
  'Bold',
  'Italic',
  'Underline',
  'Subscript',
  'Superscript',
  'Small caps',
  'Language',
  'Mantra',
  'Glossary term',
  'Mention',
  'Link',
  'Endnote',
  'Comment on selection',
];

const EXPECTED_BIBLIOGRAPHY_LABELS = [
  'Bold',
  'Italic',
  'Underline',
  'Subscript',
  'Superscript',
  'Small caps',
  'Language',
  'Glossary term',
  'Mention',
  'Link',
  'Comment on selection',
];

const EXPECTED_MAIN_LABELS = [
  'Bold',
  'Italic',
  'Underline',
  'Strikethrough',
  'Link',
  'Text alignment',
  'Word break',
];

const originalResizeObserver = global.ResizeObserver;

beforeAll(() => {
  global.ResizeObserver = class ResizeObserver {
    observe() {
      // jsdom has no ResizeObserver; Radix Popper requires the global.
    }
    unobserve() {
      // no-op
    }
    disconnect() {
      // no-op
    }
  };
});

afterAll(() => {
  global.ResizeObserver = originalResizeObserver;
});

afterEach(() => {
  jest.useRealTimers();
  editors.splice(0).forEach((editor) => editor.destroy());
});

describe('Bubble menu tooltips and accessible names', () => {
  it.each([
    [
      'TranslationBubbleMenu',
      (editor: Editor) => <TranslationBubbleMenu editor={editor} />,
      EXPECTED_TRANSLATION_LABELS,
    ],
    [
      'BibliographyBubbleMenu',
      (editor: Editor) => <BibliographyBubbleMenu editor={editor} />,
      EXPECTED_BIBLIOGRAPHY_LABELS,
    ],
    [
      'MainBubbleMenu',
      (editor: Editor) => <MainBubbleMenu editor={editor} />,
      EXPECTED_MAIN_LABELS,
    ],
  ])(
    'gives every icon-only button in %s an accessible name matching its tooltip on focus',
    async (_name, renderMenu, expectedLabels) => {
      const editor = createSelectedEditor();
      render(renderMenu(editor));

      const menu = screen.getByTestId('bubble-menu');
      const iconButtons = getIconOnlyButtons(menu);

      expect(iconButtons.length).toBe(expectedLabels.length);

      for (const [index, button] of iconButtons.entries()) {
        const expectedLabel = expectedLabels[index];
        const ariaLabel = button.getAttribute('aria-label')?.trim() ?? '';
        expect(ariaLabel).not.toBe('');
        expect(ariaLabel).toBe(expectedLabel);
        expect(screen.getByRole('button', { name: expectedLabel })).toBe(
          button,
        );

        // Radix Tooltip opens on keyboard focus and exposes the label as role="tooltip".
        fireEvent.focus(button);
        const tooltip = await screen.findByRole('tooltip');
        expect(tooltip.textContent).toBe(expectedLabel);

        fireEvent.blur(button);
        await waitFor(() => expect(screen.queryByRole('tooltip')).toBeNull());
      }
    },
  );

  it('shows tooltips on pointer hover for both action buttons and popover triggers', async () => {
    jest.useFakeTimers();
    const user = userEvent.setup({
      advanceTimers: jest.advanceTimersByTime,
    });
    const editor = createSelectedEditor();
    render(<TranslationBubbleMenu editor={editor} />);

    for (const label of ['Bold', 'Text alignment', 'Glossary term']) {
      const button = screen.getByRole('button', { name: label });
      await user.hover(button);
      act(() => {
        jest.advanceTimersByTime(800);
      });

      const tooltip = await screen.findByRole('tooltip');
      expect(tooltip.textContent).toBe(label);

      await user.keyboard('{Escape}');
      await waitFor(() => expect(screen.queryByRole('tooltip')).toBeNull());
    }
  });

  it('keeps popover triggers working and labels icon-only buttons inside the link popover', async () => {
    const user = userEvent.setup();
    const editor = createSelectedEditor(
      '<p><a href="https://84000.co">linked text</a></p>',
    );
    render(<TranslationBubbleMenu editor={editor} />);

    await user.click(screen.getByRole('button', { name: 'Link' }));
    await screen.findByPlaceholderText('Add link...');

    const applyButton = screen.getByRole('button', { name: 'Apply link' });
    const removeButton = screen.getByRole('button', { name: 'Remove link' });

    const menu = screen.getByTestId('bubble-menu');
    const unnamedButtons = getIconOnlyButtons(menu).filter(
      (button) => !button.getAttribute('aria-label')?.trim(),
    );
    expect(unnamedButtons).toEqual([]);

    for (const [button, label] of [
      [applyButton, 'Apply link'],
      [removeButton, 'Remove link'],
    ] as const) {
      fireEvent.focus(button);
      const tooltip = await screen.findByRole('tooltip');
      expect(tooltip.textContent).toBe(label);
      fireEvent.blur(button);
      await waitFor(() => expect(screen.queryByRole('tooltip')).toBeNull());
    }
  });

  it('opens dropdown popovers when clicking tooltipped triggers', async () => {
    const user = userEvent.setup();
    const editor = createSelectedEditor();
    render(<TranslationBubbleMenu editor={editor} />);

    await user.click(screen.getByRole('button', { name: 'Text alignment' }));
    expect(await screen.findByText('Justify')).toBeTruthy();

    await user.click(screen.getByRole('button', { name: 'Language' }));
    expect(await screen.findByText('Sanskrit')).toBeTruthy();
  });
});
