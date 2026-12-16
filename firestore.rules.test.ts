/**
 * Security rules verification tests for the Dirty Dozen vectors against /projects/{projectId}.
 * Executed conceptually or with @firebase/rules-unit-testing in emulator environments.
 */
export const dirtyDozenPayloads = [
  { name: 'Unauthenticated read/write', auth: null, expected: 'PERMISSION_DENIED' },
  { name: 'Unverified email write', auth: { uid: 'u1', email_verified: false }, expected: 'PERMISSION_DENIED' },
  { name: 'Identity spoofing ownerId', data: { ownerId: 'other_user' }, expected: 'PERMISSION_DENIED' },
  { name: 'Cross-tenant read/list', auth: { uid: 'u2', email_verified: true }, expected: 'PERMISSION_DENIED' },
  { name: 'Cross-tenant update/delete', auth: { uid: 'u2', email_verified: true }, expected: 'PERMISSION_DENIED' },
  { name: 'Shadow field injection', data: { isAdmin: true }, expected: 'PERMISSION_DENIED' },
  { name: 'Path ID poisoning', projectId: 'bad$id!', expected: 'PERMISSION_DENIED' },
  { name: 'Mismatched document ID', projectId: 'p1', data: { id: 'p2' }, expected: 'PERMISSION_DENIED' },
  { name: 'Immutable ownerId/createdAt mutation', update: { ownerId: 'u2' }, expected: 'PERMISSION_DENIED' },
  { name: 'Timestamp spoofing', data: { updatedAt: '2020-01-01T00:00:00Z' }, expected: 'PERMISSION_DENIED' },
  { name: 'Out-of-range resolutionWidth', data: { resolutionWidth: 999999 }, expected: 'PERMISSION_DENIED' },
  { name: 'Unbounded tracks array', data: { tracks: new Array(25).fill({}) }, expected: 'PERMISSION_DENIED' },
];
