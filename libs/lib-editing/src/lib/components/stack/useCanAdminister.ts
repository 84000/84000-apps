'use client';

import { useContext, useEffect, useState } from 'react';

import { EditorContext } from '../editor/editor-context';

/** Whether the user has `editor.admin`: false until known, and on a failed check. */
export const useCanAdminister = (): boolean => {
  const { canAdminister } = useContext(EditorContext);
  const [admin, setAdmin] = useState(false);
  useEffect(() => {
    let live = true;
    canAdminister()
      .catch(() => false)
      .then((answer) => {
        if (live) setAdmin(answer);
      });
    return () => {
      live = false;
    };
  }, [canAdminister]);
  return admin;
};
