# Security Specification — মেসখাতা (Firestore Rules)

## 1. Data Invariants
1. **Default-Deny Safety Net**: Every unspecified path under `/databases/{database}/documents` is denied for both read and write.
2. **Verified Identity Mandatory**: All reads and writes require `request.auth != null && request.auth.token.email_verified == true`. Unverified emails (even matching the admin email string) are strictly rejected.
3. **Master Gate Relational Sync**: Every subcollection document under `/messes/{messId}/...` must carry `messId == {messId}` and `ownerId == get(/databases/$(database)/documents/messes/$(messId)).data.ownerId` on creation, and `exists(/databases/$(database)/documents/messes/$(messId))` must hold.
4. **PII Isolation**: Manager emails/WhatsApp (`/messes/{messId}/private/managerConfig`) and border phone numbers (`/messes/{messId}/memberPrivate/{memberId}`) are strictly isolated and readable/writable ONLY by `isMessAdmin(messId)`.
5. **Immutable Provenance & Ownership**: `ownerId`, `messId`, `monthKey`, `date`, `memberId`, and `createdAt` cannot be altered after creation.
6. **Temporal Integrity**: All `createdAt` and `updatedAt` timestamps must strictly equal `request.time`.
7. **Strict Schema & Bounded Sizes**: Every string has an explicit `.size()` bound, every ID matches `^[a-zA-Z0-9_\-]+$`, every array has an explicit `.size() <= MAX` cap, and `keys().hasOnly(...)` / `affectedKeys().hasOnly(...)` block all shadow/ghost fields.
8. **Secure List Queries**: No `get()`/`exists()` inside `allow list`; every `allow list` validates `resource.data` directly (`resource.data.messId == messId` or `resource.data.ownerId == request.auth.uid`).

## 2. The "Dirty Dozen" Attack Payloads (Must Return PERMISSION_DENIED)
1. **Shadow Field Injection on Meal Create**: `{ ..., "isAdmin": true }` -> Blocked by `keys().hasOnly(...)`.
2. **Email Spoofing (Unverified Admin Email)**: `auth = { uid: "u2", token: { email: "shamimalam.doict@gmail.com", email_verified: false } }` -> Blocked by `email_verified == true`.
3. **PII Blanket Read by Non-Admin Border**: `GET /messes/main-mess/private/managerConfig` as normal border -> Blocked by `isMessAdmin(messId)`.
4. **Phone PII Leak by Non-Admin Border**: `GET /messes/main-mess/memberPrivate/m1` as normal border -> Blocked by `isMessAdmin(messId)`.
5. **Identity Spoofing (`submittedByUid`)**: Border submits meal with `submittedByUid: "another_uid"` -> Blocked by `incoming().submittedByUid == request.auth.uid`.
6. **Client Timestamp Forgery**: Payload supplies `updatedAt: Timestamp.fromDate(new Date("2020-01-01"))` -> Blocked by `incoming().updatedAt == request.time`.
7. **Owner Hijack on Workspace Update**: Non-admin attempts to update `/messes/main-mess` `ownerId` -> Blocked by `isMessAdmin` + immutability check.
8. **ID Poisoning (Resource Exhaustion)**: Document ID of 500 characters or invalid symbols `../evil` -> Blocked by `isValidId(...)`.
9. **Value Poisoning on Meal Update**: Setting `morning: "1MB_STRING..."` or `morning: 99999` -> Blocked by `isValidMeal(...)` type and range checks (`0..50`).
10. **Non-Admin Deleting Bazaar Record**: Border attempts `DELETE /messes/main-mess/bazaar/baz_1` -> Blocked by `isMessAdmin(messId)`.
11. **Non-Admin Modifying Fixed Expense Heads**: Border attempts `UPDATE /messes/main-mess/expenseHeads/2026-12__exp_gas` -> Blocked by `isMessAdmin(messId)`.
12. **Orphaned Subcollection Write**: Creating a meal under non-existent `/messes/fake-mess/meals/x` -> Blocked by `messExists(messId)`.
