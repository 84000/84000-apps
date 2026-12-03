'use client';

import {
  checkPermission,
  createBrowserClient,
  type DataClient,
} from '@eightyfourthousand/data-access';
import {
  Badge,
  Button,
  MutedText,
} from '@eightyfourthousand/design-system/core';
import { useEffect, useMemo, useState } from 'react';
import { createDataAccessPolicySource } from './data-access-policy-source';
import { permissionLabel } from './permission-label';
import { PolicyEditor } from './PolicyEditor';
import type { PolicyPermissions } from './policy-source';

/** Props for {@link StudioPolicyEditor}. */
export type StudioPolicyEditorProps = {
  /** Defaults to the signed-in user's browser client. */
  client?: DataClient;
};

/** `undefined` while checking; `null` when the check failed. */
type Checked = PolicyPermissions | null | undefined;

const checkPolicyPermissions = async (
  client: DataClient,
): Promise<PolicyPermissions | null> => {
  const [read, edit, admin] = await Promise.all(
    (['harness.read', 'harness.edit', 'harness.admin'] as const).map(
      (permission) => checkPermission({ client, permission }),
    ),
  );
  if (read === null || edit === null || admin === null) return null;
  return { read, edit, admin };
};

/**
 * The policy editor for the studio: storage is reached with the signed-in
 * user's client, and the controls shown follow their `harness.*` permissions.
 */
export const StudioPolicyEditor = ({ client }: StudioPolicyEditorProps) => {
  const [dataClient] = useState(() => client ?? createBrowserClient());
  const source = useMemo(
    () => createDataAccessPolicySource(dataClient),
    [dataClient],
  );
  const [permissions, setPermissions] = useState<Checked>();
  const [attempt, setAttempt] = useState(0);
  const [dirty, setDirty] = useState(false);

  useEffect(() => {
    let active = true;
    checkPolicyPermissions(dataClient).then((checked) => {
      if (active) setPermissions(checked);
    });
    return () => {
      active = false;
    };
  }, [dataClient, attempt]);

  // Leaving the page drops unsaved changes, so the browser asks first.
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const retry = () => {
    setPermissions(undefined);
    setAttempt((n) => n + 1);
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-background text-sm">
      <header className="flex flex-wrap items-center gap-2 border-b px-4 py-2">
        <h1 className="me-auto font-semibold">Translation policies</h1>
        {permissions && (
          <Badge variant="outline">{permissionLabel(permissions)}</Badge>
        )}
      </header>
      {permissions === undefined && (
        <MutedText role="status" className="p-4">
          Checking your access…
        </MutedText>
      )}
      {permissions === null && (
        <div className="flex items-center gap-2 p-4">
          <MutedText role="alert">Your access could not be checked.</MutedText>
          <Button variant="outline" size="sm" onClick={retry}>
            Try again
          </Button>
        </div>
      )}
      {permissions && (
        <PolicyEditor
          className="min-h-0 flex-1"
          source={source}
          permissions={permissions}
          onDirtyChange={setDirty}
        />
      )}
    </div>
  );
};
