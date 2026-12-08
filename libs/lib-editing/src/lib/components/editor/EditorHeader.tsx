'use client';

import { useSyncExternalStore } from 'react';
import { Badge, SaveButton } from '@eightyfourthousand/design-system';
import { useEditorState } from './EditorProvider';

export const EditorHeader = () => {
  const { dirtyStore, save, readOnly, editPermitted } = useEditorState();

  // Subscribe to dirty state directly
  const subscribe = dirtyStore.subscribe.bind(dirtyStore);
  const isDirty = useSyncExternalStore(
    subscribe,
    dirtyStore.getSnapshot.bind(dirtyStore),
    () => false,
  );
  // A save in flight keeps the button, disabled and spinning, until it
  // settles: the edits are not stored before then.
  const isSaving = useSyncExternalStore(
    subscribe,
    dirtyStore.getSaving.bind(dirtyStore),
    () => false,
  );

  return (
    <div className="px-4 py-3 flex justify-end h-12 z-10 gap-2 pointer-events-none [&>*]:pointer-events-auto">
      {readOnly && editPermitted !== undefined && (
        <Badge variant="outline" className="self-center">
          Read-only
        </Badge>
      )}
      {(isDirty || isSaving) && (
        <SaveButton size="xs" onClick={save} saving={isSaving} />
      )}
    </div>
  );
};
