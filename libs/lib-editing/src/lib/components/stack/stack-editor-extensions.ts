import type { Extensions, JSONContent } from '@tiptap/core';
import { TableOfContentsIcon } from 'lucide-react';
import { Collaboration } from '@tiptap/extension-collaboration';
import type { UndoManager, XmlFragment } from 'yjs';
import {
  BODY_ITEM_TYPES,
  type BodyItemType,
} from '@eightyfourthousand/data-access';

import {
  ABBREVIATION_KEY_RANGE,
  placeholderAbbreviationEntry,
} from '../editor/extensions/Abbreviation/Abbreviation';
import { MentionCommandSuggestion } from '../editor/extensions/Mention/MentionCommandSuggestion';
import {
  locationForPassageType,
  sectionForPassageType,
  TAB_FOR_SECTION,
} from '../shared/types';
import { withMentionAuthoring } from './mention-authoring';
import { SlashCommand } from '../editor/extensions/SlashCommand/SlashCommand';
import {
  BulletListSuggestion,
  Heading1Suggestion,
  Heading2Suggestion,
  Heading3Suggestion,
  NumberListSuggestion,
  QuoteSuggestion,
  TextSuggestion,
  getSuggestion,
} from '../editor/extensions/SlashCommand/Suggestions';
import type { CommandSuggestionItem } from '../editor/extensions/SlashCommand/SuggestionList';

import { BoundaryKeymap } from './BoundaryKeymap';
import { buildStackSchemaExtensions } from './stack-extensions';
import type { StackFocusWhere, StackKeyboardDelegate } from './types';

/*
 * The editing half of the stack's extension set: what a live editor adds to
 * the schema. Kept apart from `stack-extensions` so a reader, which only
 * parses and renders, never loads the editor's plugins.
 */

type NewEntry = {
  type: BodyItemType;
  content?: JSONContent[];
  focus?: StackFocusWhere;
};

/**
 * How "Passage" starts a new passage in a tab where each passage is one
 * entry: a fresh one after the current entry, in the form that entry takes.
 * Splitting would cut an entry in two.
 */
const NEW_ENTRY_TABS: Record<string, () => NewEntry> = {
  [locationForPassageType('abbreviations').tab]: () => ({
    type: 'abbreviations',
    content: [placeholderAbbreviationEntry()],
    focus: ABBREVIATION_KEY_RANGE,
  }),
  [locationForPassageType('endnotes').tab]: () => ({ type: 'endnotes' }),
};

/**
 * The stack's replacement for the translation schema's "Passage" slash item.
 * In most tabs it splits the passage at the cursor; in a tab of entries it
 * adds a new entry of the tab's own type.
 */
const passageSuggestionFor = (
  uuid: string,
  delegate: StackKeyboardDelegate,
  tab?: string,
): CommandSuggestionItem => ({
  title: 'Passage',
  description: 'Start a new passage.',
  keywords: ['passage'],
  icon: TableOfContentsIcon,
  command: ({ editor, range }) => {
    editor.chain().deleteRange(range).run();
    const entry = tab ? NEW_ENTRY_TABS[tab]?.() : undefined;
    if (!entry) {
      delegate.splitAtSelection(uuid);
      return;
    }
    const { $from } = editor.state.selection;
    const { type, ...options } = entry;
    if (!delegate.insertPassageAfter(uuid, type, options)) return;
    // Take away the empty top-level line the entry was typed on, which would
    // otherwise be left behind. A line inside a list or quote stays.
    const emptyLine =
      $from.depth === 1 &&
      $from.parent.content.size === 0 &&
      editor.state.doc.childCount > 1;
    if (emptyLine) {
      editor
        .chain()
        .deleteRange({ from: $from.before(), to: $from.after() })
        .run();
    }
  },
});

/** Tabs whose slash menu offers a "Passage" entry per type. */
const TYPED_PASSAGE_TABS = ['front', 'translation'];

/** "Passage", but the new passage takes `type`. */
const typedPassageSuggestionFor = (
  uuid: string,
  delegate: StackKeyboardDelegate,
  type: BodyItemType,
): CommandSuggestionItem => {
  const name = type.charAt(0).toUpperCase() + type.slice(1);
  return {
    title: name,
    description: `Start a new ${type} passage.`,
    keywords: [type, 'passage'],
    icon: TableOfContentsIcon,
    command: ({ editor, range }) => {
      editor.chain().deleteRange(range).run();
      delegate.splitAtSelection(uuid, undefined, type);
    },
  };
};

/** One entry per body type the tab holds, in the front and translation tabs. */
const typedPassageSuggestionsFor = (
  uuid: string,
  delegate: StackKeyboardDelegate,
  tab?: string,
): CommandSuggestionItem[] =>
  tab && TYPED_PASSAGE_TABS.includes(tab)
    ? BODY_ITEM_TYPES.filter(
        (type) =>
          !type.endsWith('Header') &&
          TAB_FOR_SECTION[sectionForPassageType(type)] === tab,
      ).map((type) => typedPassageSuggestionFor(uuid, delegate, type))
    : [];

/**
 * The slash menu's entries for a tab. "Passage" makes the tab's own kind of
 * passage; the front and translation tabs also offer one entry per type they
 * hold. The rest are the same in every tab.
 */
const suggestionsFor = (
  uuid: string,
  delegate: StackKeyboardDelegate,
  tab?: string,
): CommandSuggestionItem[] => [
  TextSuggestion,
  passageSuggestionFor(uuid, delegate, tab),
  ...typedPassageSuggestionsFor(uuid, delegate, tab),
  Heading1Suggestion,
  Heading2Suggestion,
  Heading3Suggestion,
  MentionCommandSuggestion,
  BulletListSuggestion,
  NumberListSuggestion,
  QuoteSuggestion,
];

export const buildStackEditorExtensions = ({
  uuid,
  fragment,
  undoManager,
  delegate,
  tab,
}: {
  uuid: string;
  fragment: XmlFragment;
  undoManager: UndoManager;
  delegate: StackKeyboardDelegate;
  tab?: string;
}): Extensions => [
  ...withMentionAuthoring(buildStackSchemaExtensions()),
  // Commands and plugins are kept out of the schema set so they do not affect
  // how a passage document is parsed or statically rendered.
  SlashCommand.configure({
    suggestion: getSuggestion(suggestionsFor(uuid, delegate, tab)),
  }),
  // The controller's persistent per-passage UndoManager is handed to the
  // undo plugin so history accumulates across mounts (its destroy is
  // neutered — the plugin destroys whatever manager it is given).
  Collaboration.configure({ fragment, yUndoOptions: { undoManager } }),
  BoundaryKeymap.configure({ uuid, delegate }),
];
