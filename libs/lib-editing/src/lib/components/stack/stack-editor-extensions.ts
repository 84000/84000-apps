import type { Extensions } from '@tiptap/core';
import { TableOfContentsIcon } from 'lucide-react';
import { Collaboration } from '@tiptap/extension-collaboration';
import type { UndoManager, XmlFragment } from 'yjs';

import {
  AbbreviationCommand,
  AbbreviationSuggestion,
} from '../editor/extensions/Abbreviation/Abbreviation';
import { MentionCommandSuggestion } from '../editor/extensions/Mention/MentionCommandSuggestion';
import { locationForPassageType } from '../shared/types';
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
import type { StackKeyboardDelegate } from './types';

/*
 * The editing half of the stack's extension set: what a live editor adds to
 * the schema. Kept apart from `stack-extensions` so a reader, which only
 * parses and renders, never loads the editor's plugins.
 */

/**
 * The stack's replacement for the translation schema's "Passage" slash item.
 */
const passageSuggestionFor = (
  uuid: string,
  delegate: StackKeyboardDelegate,
): CommandSuggestionItem => ({
  title: 'Passage',
  description: 'Start a new passage.',
  keywords: ['passage'],
  icon: TableOfContentsIcon,
  command: ({ editor, range }) => {
    editor.chain().deleteRange(range).run();
    delegate.splitAtSelection(uuid);
  },
});

/**
 * The slash menu's passage-creation entries for a tab. Abbreviation creates a
 * passage of the `abbreviations` type, so it is offered only in the tab that
 * type lives in. "Passage" splits the current one into its own type, so it
 * belongs in every tab. Entries that are not passage types are in every tab.
 */
const suggestionsFor = (
  uuid: string,
  delegate: StackKeyboardDelegate,
  tab?: string,
): CommandSuggestionItem[] => [
  TextSuggestion,
  passageSuggestionFor(uuid, delegate),
  Heading1Suggestion,
  Heading2Suggestion,
  Heading3Suggestion,
  ...(tab === locationForPassageType('abbreviations').tab
    ? [AbbreviationSuggestion]
    : []),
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
  AbbreviationCommand,
  SlashCommand.configure({
    suggestion: getSuggestion(suggestionsFor(uuid, delegate, tab)),
  }),
  // The controller's persistent per-passage UndoManager is handed to the
  // undo plugin so history accumulates across mounts (its destroy is
  // neutered — the plugin destroys whatever manager it is given).
  Collaboration.configure({ fragment, yUndoOptions: { undoManager } }),
  BoundaryKeymap.configure({ uuid, delegate }),
];
