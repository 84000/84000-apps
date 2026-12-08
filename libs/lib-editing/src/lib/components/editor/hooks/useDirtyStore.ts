'use client';

import { useState } from 'react';

export interface DirtyStore {
  isDirty: boolean;
  /** Whether a save is running. Its edits are not stored until it settles. */
  isSaving: boolean;
  listeners: Set<() => void>;
  subscribe(listener: () => void): () => void;
  setDirty(value: boolean): void;
  setSaving(value: boolean): void;
  getSnapshot(): boolean;
  getSaving(): boolean;
}

export const useDirtyStore = (): DirtyStore => {
  // A lazy useState initialiser gives the same one-per-component instance as a
  // ref, but is safe to read during render. It also avoids rebuilding the
  // object literal on every render, which `useRef` did.
  const [store] = useState<DirtyStore>(() => ({
    isDirty: false,
    isSaving: false,
    listeners: new Set<() => void>(),
    subscribe(listener: () => void) {
      this.listeners.add(listener);
      return () => this.listeners.delete(listener);
    },
    setDirty(value: boolean) {
      if (this.isDirty !== value) {
        this.isDirty = value;
        this.listeners.forEach((listener) => listener());
      }
    },
    setSaving(value: boolean) {
      if (this.isSaving !== value) {
        this.isSaving = value;
        this.listeners.forEach((listener) => listener());
      }
    },
    getSnapshot() {
      return this.isDirty;
    },
    getSaving() {
      return this.isSaving;
    },
  }));

  return store;
};
