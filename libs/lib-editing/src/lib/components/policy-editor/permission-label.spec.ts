import { permissionLabel } from './permission-label';

describe('permissionLabel', () => {
  it.each([
    [{ read: false, edit: false, admin: false }, 'No access'],
    [{ read: true, edit: false, admin: false }, 'Read-only'],
    [{ read: true, edit: true, admin: false }, 'Can edit'],
    [{ read: true, edit: true, admin: true }, 'Admin'],
  ])('%j is %s', (permissions, label) => {
    expect(permissionLabel(permissions)).toBe(label);
  });
});
