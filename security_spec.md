# Security Specification: Pro Video Studio

## 1. Data Invariants
- Every document in `/projects/{projectId}` belongs exclusively to a single authenticated, email-verified user (`ownerId == request.auth.uid`).
- Document IDs (`projectId`) and entity IDs (`id`, `ownerId`) must conform to `^[a-zA-Z0-9_\-]+$` with length 1–128.
- No unauthenticated reads, lists, or writes are permitted anywhere in Firestore.
- `createdAt` and `ownerId` and `id` are immutable once created.
- `createdAt` (on create) and `updatedAt` (on create & update) must equal `request.time`.
- Array sizes are strictly bounded (`tracks <= 20`, `clips <= 500`, `mediaRefs <= 200`) and first-element type checked.
- No extra/shadow fields are allowed (`hasOnly`).

## 2. Dirty Dozen Adversarial Payloads
1. Unauthenticated create/read/update/delete on `/projects/proj_1`.
2. Authenticated user with `email_verified: false` creating `/projects/proj_1`.
3. Identity spoofing: User A setting `ownerId: "user_b"` during create.
4. Cross-tenant read/list: User A reading or listing User B's project.
5. Cross-tenant update/delete: User A updating or deleting User B's project.
6. Shadow field injection: Adding `isAdmin: true` or `extraFlag: 1` on create or update.
7. Path ID poisoning: Creating `/projects/invalid$id!` or `projectId` > 128 chars.
8. Mismatched document ID: Creating `/projects/proj_1` with `data.id = "proj_2"`.
9. Immutable field mutation: Updating `ownerId` or `createdAt` on an existing project.
10. Timestamp spoofing: Sending client-forged `createdAt` or `updatedAt` != `request.time`.
11. Type/range poisoning: Sending `resolutionWidth: 999999` or `name: ""` or `name` > 120 chars.
12. Unbounded array poisoning: Sending `tracks` with 25 items or `tracks[0]` as a string instead of a map.
