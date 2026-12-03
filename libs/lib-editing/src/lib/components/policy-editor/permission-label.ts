import type { PolicyPermissions } from './policy-source';

/** The viewer's policy permissions, in a word or two. */
export const permissionLabel = ({ read, edit, admin }: PolicyPermissions) => {
  if (!read) return 'No access';
  if (admin) return 'Admin';
  return edit ? 'Can edit' : 'Read-only';
};
