/**
 * Firestore Security Rules Specification & Dirty-Dozen Adversarial Test Cases
 * (Reference suite for Firebase Emulator / @firebase/rules-unit-testing)
 */

export interface AdversarialCase {
  id: number;
  name: string;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  path: string;
  auth: { uid: string; email?: string; email_verified?: boolean } | null;
  payload?: Record<string, unknown>;
  expected: 'PERMISSION_DENIED';
}

export const DIRTY_DOZEN_CASES: AdversarialCase[] = [
  {
    id: 1,
    name: 'Shadow Field Injection on Meal Create',
    operation: 'create',
    path: '/messes/main-mess/meals/2026-12__2026-12-02__m1',
    auth: { uid: 'border_1', email: 'border1@gmail.com', email_verified: true },
    payload: {
      messId: 'main-mess',
      ownerId: 'manager_uid',
      monthKey: '2026-12',
      date: '2026-12-02',
      memberId: 'm1',
      morning: 1,
      noon: 1,
      night: 1,
      isLate: false,
      submittedByUid: 'border_1',
      isAdmin: true,
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 2,
    name: 'Email Spoofing (Unverified Admin Email)',
    operation: 'get',
    path: '/messes/main-mess/private/managerConfig',
    auth: { uid: 'spoof_uid', email: 'shamimalam.doict@gmail.com', email_verified: false },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 3,
    name: 'PII Blanket Read of Manager Config by Non-Admin Border',
    operation: 'get',
    path: '/messes/main-mess/private/managerConfig',
    auth: { uid: 'border_1', email: 'border1@gmail.com', email_verified: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 4,
    name: 'Phone PII Leak by Non-Admin Border',
    operation: 'get',
    path: '/messes/main-mess/memberPrivate/m1',
    auth: { uid: 'border_1', email: 'border1@gmail.com', email_verified: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 5,
    name: 'Identity Spoofing on Meal Create (submittedByUid mismatch)',
    operation: 'create',
    path: '/messes/main-mess/meals/2026-12__2026-12-02__m2',
    auth: { uid: 'border_1', email: 'border1@gmail.com', email_verified: true },
    payload: {
      messId: 'main-mess',
      ownerId: 'manager_uid',
      monthKey: '2026-12',
      date: '2026-12-02',
      memberId: 'm2',
      morning: 1,
      noon: 1,
      night: 1,
      isLate: false,
      submittedByUid: 'someone_else',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 6,
    name: 'Client Timestamp Forgery',
    operation: 'create',
    path: '/messes/main-mess/bazaar/baz_fake',
    auth: { uid: 'border_1', email: 'border1@gmail.com', email_verified: true },
    payload: {
      messId: 'main-mess',
      ownerId: 'manager_uid',
      monthKey: '2026-12',
      date: '2026-12-02',
      memberId: 'm1',
      description: 'চাল',
      amount: 500,
      linkedDepositId: '',
      submittedByUid: 'border_1',
      createdAt: '2020-01-01T00:00:00Z',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 7,
    name: 'Workspace Owner Hijack',
    operation: 'update',
    path: '/messes/main-mess',
    auth: { uid: 'border_1', email: 'border1@gmail.com', email_verified: true },
    payload: { ownerId: 'border_1' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 8,
    name: 'ID Poisoning (Oversized / Invalid Characters)',
    operation: 'create',
    path: '/messes/main-mess/meals/' + 'x'.repeat(200),
    auth: { uid: 'border_1', email: 'border1@gmail.com', email_verified: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 9,
    name: 'Value Poisoning on Meal Update (Out-of-range / Wrong Type)',
    operation: 'update',
    path: '/messes/main-mess/meals/2026-12__2026-12-02__m1',
    auth: { uid: 'border_1', email: 'border1@gmail.com', email_verified: true },
    payload: { morning: 999999 },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 10,
    name: 'Non-Admin Deleting Bazaar Entry',
    operation: 'delete',
    path: '/messes/main-mess/bazaar/baz_1',
    auth: { uid: 'border_1', email: 'border1@gmail.com', email_verified: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 11,
    name: 'Non-Admin Modifying Fixed Expense Heads or Templates',
    operation: 'update',
    path: '/messes/main-mess/expenseTemplates/exp_gas',
    auth: { uid: 'border_1', email: 'border1@gmail.com', email_verified: true },
    payload: { enabled: false },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 12,
    name: 'Orphaned Subcollection Write under Non-Existent Mess',
    operation: 'create',
    path: '/messes/ghost-mess/meals/2026-12__2026-12-02__m1',
    auth: { uid: 'border_1', email: 'border1@gmail.com', email_verified: true },
    expected: 'PERMISSION_DENIED',
  },
];
