'use client';

import { createContext } from 'react';
import { TriangleAlertIcon } from 'lucide-react';
import type { Work } from '@eightyfourthousand/data-access';
import {
  type ReplacedGlossaryDefinition,
  type ReplacedPassage,
} from '@eightyfourthousand/client-graphql';
import { toast } from '@eightyfourthousand/design-system';
import { type DirtyStore } from './hooks/useDirtyStore';

/**
 * What a save did: nothing to save, saved, or failed. `unknown` is a failure
 * that may have been applied anyway, because the answer to the write was lost.
 */
export type SaveOutcome = 'none' | 'saved' | 'failed' | 'unknown' | 'conflict';

/**
 * A save whose answer was lost. It is all or nothing, and nothing it sent is
 * settled until the stored passages show whether it was applied.
 */
export type UnconfirmedSave = {
  /** Passages it wrote. */
  sent: string[];
  /** Of those, the ones new to the server, as far as the editor knows. */
  inserted: string[];
  /** Passages it deleted. */
  deleted: string[];
  /** Passages changed since it was sent, which a reload would discard. */
  newerChanges: () => number;
  /** It was not applied: leave its changes for the next save to send. */
  restore: () => Promise<void>;
  /**
   * It neither created nor deleted a passage, so sending it again writes the
   * same thing, and its changes are left for the next save.
   */
  replayable?: boolean;
};

/** What one part of a save reports. */
export type SaveReport = {
  outcome: SaveOutcome;
  /** Set when the outcome is unknown. */
  unconfirmed?: UnconfirmedSave;
  /**
   * Set when the save was refused because passages changed elsewhere since
   * they were loaded: their labels.
   */
  conflict?: { passages: string[] };
};

/** The editing surface a save writes: the passage stack registers one. */
export type SaveHandler = {
  save: () => Promise<SaveReport>;
  /** Whether it holds changes the last save did not write. */
  isDirty: () => boolean;
  /** How many passages hold changes the last save did not write. */
  unsavedChanges: () => number;
  /** Moves with every local edit, even one that changes no count. */
  revision?: () => string;
  /** Take in passages the server rewrote, such as by a replace. */
  applyReplaced?: (passages: ReplacedPassage[]) => void;
  /** Take in glossary definitions the server rewrote, such as by a replace. */
  applyReplacedDefinitions?: (entries: ReplacedGlossaryDefinition[]) => void;
  /** Delete an endnote and its links, if the handler holds the endnotes. */
  deleteEndnote?: (uuid: string) => Promise<boolean>;
  /**
   * Take a comment thread's anchors off every passage and entry the handler
   * holds, loading `passageUuids` and the glossary `entryUuids` first so
   * anchors outside the window go too. Returns those that could not be
   * loaded, in which case nothing was removed.
   */
  removeCommentAnchors?: (
    comment: string,
    passageUuids?: string[],
    entryUuids?: string[],
    mode?: 'edit' | 'adjustment',
  ) => string[] | Promise<string[]>;
};

/** Endnote labels as the editor holds them, unsaved and renumbered ones too. */
export type EndnoteLabels = {
  /** The label of an endnote, if the editor holds it. */
  label: (uuid: string) => string | undefined;
  /** Call `listener` whenever a label may have changed. */
  observe: (listener: () => void) => () => void;
};

/** What the editor context offers its consumers. */
export interface EditorContextState {
  work: Work;
  dirtyStore: DirtyStore;
  canEdit(): Promise<boolean>;
  /**
   * Whether the user may make administrative changes to the work — those that
   * bypass the publishing workflow and go live immediately, such as editing
   * titles. A stricter bar than `canEdit`.
   */
  canAdminister(): Promise<boolean>;
  /**
   * Whether the editor shows the work read-only: the user may not edit it, or
   * chose to read it. True until the permission check answers.
   */
  readOnly: boolean;
  /** Whether the user may edit the work; undefined until the check answers. */
  editPermitted?: boolean;
  /** Whether the user chose to read rather than edit, remembered per browser. */
  readOnlyChosen: boolean;
  /**
   * Choose to read or edit. Turning read-only on saves pending changes first,
   * since the live editors unmount.
   */
  setReadOnlyChosen: (readOnly: boolean) => Promise<void>;
  applyReplacedPassages: (passages: ReplacedPassage[]) => Promise<void>;
  /** Show glossary definitions as a replace left them. */
  applyReplacedDefinitions: (entries: ReplacedGlossaryDefinition[]) => void;
  /** Delete an endnote through the passage stack. False when it can't. */
  deleteEndnote: (uuid: string) => Promise<boolean>;
  /**
   * Take a comment thread's anchors off the passages and entries the stack
   * holds, including those not drawn, after loading `passageUuids` and the
   * glossary `entryUuids`. Returns those that could not be loaded, in which
   * case nothing was removed.
   */
  removeCommentAnchors: (
    comment: string,
    passageUuids?: string[],
    entryUuids?: string[],
    mode?: 'edit' | 'adjustment',
  ) => Promise<string[]>;
  /** The stack's endnote labels, or null when no stack holds them. */
  endnoteLabels: EndnoteLabels | null;
  /**
   * Offer the stack's endnote labels, or withdraw them with null. Hover cards
   * are drawn outside the stack, so they read its labels from here.
   */
  registerEndnoteLabels: (labels: EndnoteLabels | null) => void;
  save: () => Promise<void>;
  /** Whether a save is running. */
  isSaving: () => boolean;
  /**
   * Register what a save writes, or stop with null.
   *
   * The passage stack materializes rows from its own documents rather than
   * from a TipTap editor, and this provider cannot call into it — the stack
   * sits behind a dynamic boundary so its `@tiptap/y-tiptap` imports stay out
   * of the server bundle. So the stack registers instead.
   */
  registerSaveHandler: (handler: SaveHandler | null) => void;
}

export const EditorContext = createContext<EditorContextState>({
  work: {
    uuid: '',
    title: '',
    section: '',
    pages: 0,
    publicationDate: new Date(),
    publicationVersion: '0.0.0',
    restriction: false,
    toh: [],
  },
  dirtyStore: {
    isDirty: false,
    isSaving: false,
    listeners: new Set(),
    subscribe: () => () => {
      // No-op cleanup - safe for useSyncExternalStore in reader mode
    },
    setDirty: () => {
      // No-op when outside provider (reader mode)
    },
    setSaving: () => {
      // No-op when outside provider (reader mode)
    },
    getSnapshot: () => false,
    getSaving: () => false,
  },
  canEdit: async () => false,
  canAdminister: async () => false,
  readOnly: true,
  readOnlyChosen: false,
  setReadOnlyChosen: async () => {
    // No-op when outside provider (reader mode)
  },
  isSaving: () => false,
  registerSaveHandler: () => {
    // No-op when outside provider (reader mode)
  },
  applyReplacedPassages: async () => {
    // No-op when outside provider
  },
  applyReplacedDefinitions: () => {
    // No-op when outside provider
  },
  deleteEndnote: async () => false,
  removeCommentAnchors: async () => [],
  endnoteLabels: null,
  registerEndnoteLabels: () => {
    // No-op when outside provider (reader mode)
  },
  save: async () => {
    toast('Unable to save.', {
      icon: <TriangleAlertIcon className="size-4 text-warning" />,
    });
  },
});
