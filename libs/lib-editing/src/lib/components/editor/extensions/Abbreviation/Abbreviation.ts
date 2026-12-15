import { Extension, Node, type JSONContent } from '@tiptap/core';
import { mergeAttributes } from '@tiptap/react';
import { CommandSuggestionItem } from '../SlashCommand/SuggestionList';
import { TableIcon } from 'lucide-react';
import { v4 as uuidv4 } from 'uuid';

export interface AbbreviationOptions {
  HTMLAttributes: Record<string, unknown>;
}

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    abbreviationCommand: {
      insertAbbreviation: () => ReturnType;
    };
  }
}

/**
 * A new abbreviation entry, holding placeholders for its key and expansion.
 * They are not left empty: an empty inline node can't hold the caret, so
 * typing would land outside it.
 */
export const placeholderAbbreviationEntry = (): JSONContent => ({
  type: 'paragraph',
  content: [
    {
      type: 'abbreviation',
      content: [{ type: 'text', text: 'A' }],
      attrs: { uuid: uuidv4() },
    },
    {
      type: 'hasAbbreviation',
      content: [{ type: 'text', text: 'Abbreviation' }],
      attrs: { uuid: uuidv4() },
    },
  ],
});

/** The key's placeholder in `placeholderAbbreviationEntry`, to select. */
export const ABBREVIATION_KEY_RANGE = { from: 2, to: 3 };

export const AbbreviationCommand = Extension.create({
  name: 'abbreviationCommand',

  addCommands() {
    return {
      insertAbbreviation:
        () =>
        ({ commands }) => {
          return commands.insertContent(placeholderAbbreviationEntry());
        },
    };
  },
});

export const AbbreviationSuggestion: CommandSuggestionItem = {
  title: 'Abbreviation',
  description: 'Insert an abbreviation',
  keywords: ['abbreviation'],
  icon: TableIcon,
  command: ({ editor, range }) => {
    editor.chain().focus().deleteRange(range).insertAbbreviation().run();
  },
};

export const Abbreviation = Node.create<AbbreviationOptions>({
  name: 'abbreviation',
  group: 'inline',
  content: 'inline*',
  inline: true,

  addAttributes() {
    return {
      abbreviation: {
        default: undefined,
        parseHTML(element: HTMLElement) {
          return element.getAttribute('abbreviation');
        },
        renderHTML: (attributes) =>
          attributes.abbreviation
            ? { abbreviation: attributes.abbreviation }
            : {},
      },
    };
  },

  addOptions() {
    return {
      HTMLAttributes: {
        class: 'italic break-words',
      },
    };
  },

  parseHTML() {
    return [{ tag: 'span[type="abbreviation"]' }];
  },

  renderHTML({ HTMLAttributes }: { HTMLAttributes: Record<string, unknown> }) {
    return [
      'span',
      mergeAttributes(this.options.HTMLAttributes, HTMLAttributes, {
        type: 'abbreviation',
      }),
      0,
    ];
  },
});

export const HasAbbreviation = Node.create<AbbreviationOptions>({
  name: 'hasAbbreviation',
  group: 'inline',
  content: 'inline*',
  inline: true,

  addAttributes() {
    return {
      abbreviation: {
        default: undefined,
        parseHTML(element: HTMLElement) {
          return element.getAttribute('abbreviation');
        },
        renderHTML: (attributes) =>
          attributes.abbreviation
            ? { abbreviation: attributes.abbreviation }
            : {},
      },
    };
  },

  addOptions() {
    return {
      // break-words lets long, unbreakable tokens in the explanation wrap
      // rather than overflow the column and force horizontal scroll.
      HTMLAttributes: {
        class: 'break-words',
      },
    };
  },

  parseHTML() {
    return [{ tag: 'span[type=hasAbbreviation]' }];
  },

  renderHTML({ HTMLAttributes }: { HTMLAttributes: Record<string, unknown> }) {
    return [
      'span',
      mergeAttributes(this.options.HTMLAttributes, HTMLAttributes, {
        type: 'hasAbbreviation',
      }),
      0,
    ];
  },
});
